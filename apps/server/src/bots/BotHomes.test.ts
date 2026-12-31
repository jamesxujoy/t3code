import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as HomeProjects from "../homes/HomeProjects.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import type * as ServerSettings from "../serverSettings.ts";
import * as BotHomes from "./BotHomes.ts";

const codex: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("these tests start no turn"),
};

const layer = (
  baseDir: string,
  projects: (
    real: ProjectService.ProjectService["Service"],
  ) => ProjectService.ProjectService["Service"] = (real) => real,
  models: {
    readonly settings?: Parameters<typeof ServerSettings.layerTest>[0];
    readonly providerRegistry?: Layer.Layer<ProviderRegistry.ProviderRegistry>;
  } = {
    settings: { defaultModelSelection: { instanceId: codex.instanceId, model: "gpt-5.5" } },
  },
) =>
  Layer.fresh(BotHomes.layer.pipe(Layer.provide(HomeProjects.layer))).pipe(
    Layer.provide(
      Layer.effect(
        ProjectService.ProjectService,
        ProjectService.ProjectService.pipe(Effect.map(projects)),
      ),
    ),
    Layer.provideMerge(
      McpToolkitSupport.makeMcpTestBaseLayer({
        name: "bot-homes",
        baseDir,
        adapterRegistry: ProviderAdapterRegistry.layerFromAdapters([codex]),
        ...models,
      }),
    ),
  );

const tempDir = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "t3-bots-" })),
);

it.effect("gives bots with the same name separate homes and memories", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const bots = yield* BotHomes.BotHomes;
      const projects = yield* ProjectService.ProjectService;

      const first = yield* bots.create({ name: "小助手", purpose: "每天早上检查 CI" });
      const second = yield* bots.create({ name: "小助手" });

      assert.notEqual(first.workspaceRoot, second.workspaceRoot);
      assert.equal(path.dirname(first.workspaceRoot), bots.root);
      const read = (file: string) => fs.readFileString(path.join(first.workspaceRoot, file));
      assert.include(yield* read("SOUL.md"), "每天早上检查 CI");
      // Claude Code only sees the role and memory through these imports.
      assert.equal(yield* read("CLAUDE.md"), "@AGENTS.md\n@SOUL.md\n@MEMORY.md\n");
      assert.isTrue(yield* fs.exists(path.join(first.workspaceRoot, "MEMORY.md")));

      const { projects: stored } = yield* projects.snapshot;
      assert.sameMembers(
        stored.map((project) => project.id),
        [first.projectId, second.projectId],
      );
      assert.equal(stored[0]?.title, "小助手");
    }).pipe(Effect.provide(layer(baseDir)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("leaves no folder behind when the project cannot be created", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    yield* Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const bots = yield* BotHomes.BotHomes;
      const error = yield* Effect.flip(bots.create({ name: "Scout" }));
      assert.equal(error._tag, "BotCreateError");
      assert.deepEqual(yield* fs.readDirectory(bots.root), []);
    }).pipe(
      Effect.provide(
        layer(baseDir, (real) => ({
          ...real,
          create: (input) => real.create({ ...input, workspaceRoot: `${baseDir}/missing` }),
        })),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("keeps one home thread until it is archived", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    yield* Effect.gen(function* () {
      const bots = yield* BotHomes.BotHomes;
      const threads = yield* ThreadManagement.ThreadManagementService;
      const { projectId } = yield* bots.create({ name: "Scout" });
      const first = yield* bots.openHome(projectId);
      assert.deepEqual(yield* bots.openHome(projectId), first);
      yield* threads.dispatch({
        type: "thread.archive",
        commandId: CommandId.make("archive-home"),
        threadId: first.threadId,
      });
      const second = yield* bots.openHome(projectId);
      assert.notEqual(second.threadId, first.threadId);
      assert.deepEqual(yield* bots.openHome(projectId), second);
    }).pipe(Effect.provide(layer(baseDir)));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("opens on a ready provider when no default model was ever chosen", () =>
  Effect.gen(function* () {
    const baseDir = yield* tempDir;
    const ready: ServerProvider = {
      instanceId: codex.instanceId,
      driver: codex.driver,
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: ["small", "large"].map((slug) => ({
        slug,
        name: slug,
        isCustom: false,
        isDefault: slug === "large",
        capabilities: null,
      })),
      slashCommands: [],
      skills: [],
    };
    const providerRegistry = Layer.effect(
      ProviderRegistry.ProviderRegistry,
      ProviderRegistry.ProviderRegistry.pipe(
        Effect.map((real) => ({ ...real, getProviders: Effect.succeed([ready]) })),
      ),
    ).pipe(Layer.provide(ProviderRegistry.layerEmpty));
    yield* Effect.gen(function* () {
      const bots = yield* BotHomes.BotHomes;
      const threads = yield* ThreadManagement.ThreadManagementService;
      const { projectId } = yield* bots.create({ name: "Scout" });
      const { threadId } = yield* bots.openHome(projectId);
      const shell = yield* threads.getThreadShell(threadId);
      assert.deepEqual(shell?.modelSelection, { instanceId: codex.instanceId, model: "large" });
    }).pipe(Effect.provide(layer(baseDir, undefined, { providerRegistry })));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
