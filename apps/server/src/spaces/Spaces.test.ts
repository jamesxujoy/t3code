import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import * as HomeProjects from "../homes/HomeProjects.ts";
import * as LaunchNotices from "../mcp/LaunchNotices.ts";
import { ClaudeProviderCapabilities } from "../orchestration-v2/Adapters/ClaudeAdapter.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as SpaceReports from "./SpaceReports.ts";
import * as Spaces from "./Spaces.ts";

const driver = ProviderDriverKind.make("claudeAgent");
const instanceId = ProviderInstanceId.make("claudeAgent");
const modelSelection = { instanceId, model: "claude-test" };

const layer = (baseDir: string, turns: Array<McpToolkitSupport.ScriptedStartedTurn>) =>
  SpaceReports.layer.pipe(
    Layer.provideMerge(Layer.merge(Spaces.layer, LaunchNotices.layer)),
    Layer.provide(HomeProjects.layer),
    Layer.provideMerge(
      McpToolkitSupport.makeMcpTestBaseLayer({
        name: "spaces",
        baseDir,
        runEffectWorker: true,
        settings: { defaultModelSelection: modelSelection },
        adapterRegistry: ProviderAdapterRegistry.layerFromAdapters([
          McpToolkitSupport.makeScriptedProviderAdapter({
            instanceId,
            driver,
            model: modelSelection.model,
            cwd: baseDir,
            capabilities: ClaudeProviderCapabilities,
            turns,
          }),
        ]),
      }),
    ),
    Layer.fresh,
  );

const seen = Effect.fnUntraced(function* (
  predicate: (event: OrchestrationV2DomainEvent) => boolean,
) {
  const event = yield* (yield* EventSink.EventSinkV2).stream({ afterSequence: 0 }).pipe(
    Stream.filter((stored) => predicate(stored.event)),
    Stream.runHead,
    Effect.timeoutOption("5 seconds"),
  );
  assert.isTrue(Option.isSome(Option.flatten(event)), "the expected event arrived");
});

const launch = Effect.fnUntraced(function* (
  name: string,
  projectId: ProjectId,
  launchedFrom: ThreadId,
) {
  const threadId = ThreadId.make(`thread:${name}`);
  yield* (yield* ThreadLaunch.ThreadLaunchService).launch({
    commandId: CommandId.make(`launch:${name}`),
    threadId,
    projectId,
    title: name,
    titleRenamed: true,
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    workspaceStrategy: { type: "root" },
    initialMessage: { messageId: MessageId.make(`message:${name}`), text: name, attachments: [] },
    launchedFrom: { threadId: launchedFrom },
    createdBy: "agent",
    creationSource: "mcp",
  });
  yield* seen(
    (event) =>
      event.threadId === threadId &&
      event.type === "provider-turn.updated" &&
      event.payload.status === "running",
  );
  return threadId;
});

const tempDir = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "t3-spaces-" })),
);

const makeSpace = Effect.fnUntraced(function* (baseDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spaces = yield* Spaces.Spaces;
  const workspaceRoot = path.join(baseDir, "code");
  yield* fs.makeDirectory(workspaceRoot);
  const code = yield* (yield* ProjectService.ProjectService).create({
    commandId: CommandId.make("create-code"),
    projectId: ProjectId.make("code"),
    title: "Code",
    workspaceRoot,
  });
  const { projectId } = yield* spaces.create({
    name: "发布 2.0",
    goal: "Ship version 2",
    projectIds: [code.id],
  });
  const { threadId: home } = yield* spaces.openHome(projectId);
  return { code, projectId, home, spaces };
});

const homeNotices = Effect.fnUntraced(function* (home: ThreadId) {
  const { messages } = yield* (yield* ThreadManagement.ThreadManagementService).getThreadRecords(
    home,
    ["messages"],
  );
  return messages.filter((message) => message.notification !== undefined);
});

it.live("a space follows the threads its main chat starts, and the ones those start", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    const turns: Array<McpToolkitSupport.ScriptedStartedTurn> = [];
    yield* Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const reports = yield* SpaceReports.SpaceReports;
      const { code, projectId, home, spaces } = yield* makeSpace(baseDir);
      yield* reports.start();

      const child = yield* launch("child", code.id, home);
      const grandchild = yield* launch("grandchild", code.id, child);
      const outsider = yield* launch("outsider", code.id, ThreadId.make("thread:gone"));
      assert.equal(yield* spaces.spaceOf(child), projectId);
      assert.equal(yield* spaces.spaceOf(grandchild), projectId);
      assert.isNull(yield* spaces.spaceOf(outsider));

      // A question reaches the main chat, and is withdrawn when the user answers it first.
      const { runs } = yield* threads.getThreadRecords(child, ["runs"]);
      const requestId = RuntimeRequestId.make("question");
      const now = yield* DateTime.now;
      const events = yield* EventSink.EventSinkV2;
      yield* events.write({
        events: [
          {
            id: EventId.make("question:pending"),
            type: "runtime-request.updated",
            threadId: child,
            occurredAt: now,
            payload: {
              id: requestId,
              nodeId: runs[0]!.rootNodeId!,
              providerTurnId: null,
              nativeRequestRef: null,
              kind: "user_input",
              status: "pending",
              responseCapability: { type: "message" },
              createdAt: now,
              resolvedAt: null,
            },
          },
        ],
      });
      yield* seen(
        (event) =>
          event.threadId === home &&
          event.type === "message.updated" &&
          event.payload.text.includes(requestId),
      );

      // The child's turn ends, and the main chat hears of it once.
      const { turn, events: provider } = turns.find((entry) => entry.turn.threadId === child)!;
      const { providerTurns } = yield* threads.getThreadProjection(child);
      const providerTurn = providerTurns.find((entry) => entry.runAttemptId === turn.attemptId)!;
      yield* Queue.offerAll(provider, [
        {
          type: "provider_turn.updated",
          driver,
          providerTurn: { ...providerTurn, status: "completed", completedAt: now },
        },
        {
          type: "turn.terminal",
          driver,
          providerThreadId: providerTurn.providerThreadId,
          providerTurnId: providerTurn.id,
          runOrdinal: turn.runOrdinal,
          status: "completed",
          failure: null,
          threadDisposition: "reusable",
        },
      ]);
      const ended = (event: OrchestrationV2DomainEvent) =>
        event.threadId === home &&
        event.type === "message.updated" &&
        event.payload.notification?.outcome === "completed";
      yield* seen(ended);
      yield* reports.catchUp;
      const notices = yield* homeNotices(home);
      assert.lengthOf(
        notices.filter((message) => message.notification?.outcome === "completed"),
        1,
      );
    }).pipe(Effect.provide(layer(baseDir, turns)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live("a space catches up on threads it missed, and lists them for a new main chat", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const threads = yield* ThreadManagement.ThreadManagementService;
      const reports = yield* SpaceReports.SpaceReports;
      const { code, projectId, home, spaces } = yield* makeSpace(baseDir);
      // Reports never started, as when the server stopped right after the launch.
      const child = yield* launch("child", code.id, home);
      assert.isNull(yield* spaces.spaceOf(child));
      yield* reports.catchUp;
      assert.equal(yield* spaces.spaceOf(child), projectId);

      yield* spaces.update({ projectId, goal: "Ship version 3", projectIds: [code.id] });
      yield* threads.dispatch({
        type: "thread.archive",
        commandId: CommandId.make("archive-home"),
        threadId: home,
      });
      assert.isNull(yield* spaces.homeThread(projectId));
      const next = yield* spaces.openHome(projectId);
      assert.notEqual(next.threadId, home);
      const project = Option.getOrThrow(
        yield* (yield* ProjectService.ProjectService).getById(projectId),
      );
      const file = yield* fs.readFileString(path.join(project.workspaceRoot, "SPACE.md"));
      for (const text of ["Ship version 3", code.workspaceRoot, `threadId \`${child}\``])
        assert.include(file, text);
      const listed = yield* spaces.subscribeList().pipe(Stream.runHead);
      assert.deepEqual(Option.getOrThrow(listed).spaces, [
        { projectId, goal: "Ship version 3", projectIds: [code.id], threadIds: [child] },
      ]);
    }).pipe(Effect.provide(layer(baseDir, [])));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
