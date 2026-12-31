import {
  CommandId,
  MessageId,
  type ProjectId,
  type RuntimeRequestId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as LaunchNotices from "../mcp/LaunchNotices.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { forkParked } from "../serverActivation.ts";
import * as Spaces from "./Spaces.ts";

/**
 * Keeps a space's main chat informed: puts each thread it leads to in the space, and tells the chat
 * when one of them finishes a turn or asks the user something.
 */
export class SpaceReports extends Context.Service<
  SpaceReports,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
    /** Redoes what a crash may have cut short. Everything in it is safe to repeat. */
    readonly catchUp: Effect.Effect<void>;
  }
>()("t3/spaces/SpaceReports") {}

const questionKey = (threadId: ThreadId, requestId: RuntimeRequestId) => `${threadId}:${requestId}`;
const questionMessageId = (key: string) => MessageId.make(`message:space-question:${key}`);

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const spaces = yield* Spaces.Spaces;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const notices = yield* LaunchNotices.LaunchNotices;

  const joinLauncher = Effect.fnUntraced(function* (threadId: ThreadId, launcherId: ThreadId) {
    const launcher = yield* threads.getThreadShell(launcherId);
    if (launcher === null) return;
    yield* spaces.join({
      threadId,
      launcher: { threadId: launcherId, projectId: launcher.projectId },
    });
  });

  const reportEnd = Effect.fnUntraced(function* (
    space: ProjectId,
    threadId: ThreadId,
    run: OrchestrationV2Run,
  ) {
    // The notice of the run it continues follows it.
    if (run.restartContinuationOfRunId != null) return;
    const message = (yield* threads.getMessagesById(threadId, [run.userMessageId])).get(
      run.userMessageId,
    );
    // The run that delegated the task is reported once its tasks are done.
    if (message?.notification?.source.kind === "delegated_task") return;
    const home = yield* spaces.homeThread(space);
    const thread = yield* threads.getThreadShell(threadId);
    if (home === null || thread === null) return;
    yield* notices.watch({
      callerId: home,
      environmentId: null,
      threadId,
      projectId: thread.projectId,
      runId: run.id,
      link: null,
    });
  });

  const reportQuestion = Effect.fnUntraced(function* (
    space: ProjectId,
    threadId: ThreadId,
    requestId: RuntimeRequestId,
  ) {
    const home = yield* spaces.homeThread(space);
    const thread = yield* threads.getThreadShell(threadId);
    if (home === null || thread === null) return;
    const { runtimeRequests } = yield* threads.getThreadRecords(threadId, ["runtimeRequests"], {
      runtimeRequestStatuses: ["pending"],
    });
    if (!runtimeRequests.some((request) => request.id === requestId)) return;
    const key = questionKey(threadId, requestId);
    yield* threads.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`server:space-question:${key}`),
      threadId: home,
      messageId: questionMessageId(key),
      text: `Thread ${threadId} of this space asked a question. Read it with t3_pending_request action read, threadId ${threadId}, and requestId ${requestId}. Answer it with action respond when the answer follows from the goal or the user's instructions; otherwise ask the user, then answer it. If it is no longer pending, it was answered or dismissed.`,
      notification: {
        source: { kind: "system", launchedThreadId: threadId },
        threads: [{ threadId }],
        outcome: "updated",
        summary: `"${thread.title}" has a question`,
      },
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "agent",
      creationSource: "server",
    });
  });

  /** An answered question no longer needs the main chat's turn, if that has not started yet. */
  const dropQuestion = Effect.fnUntraced(function* (
    space: ProjectId,
    threadId: ThreadId,
    requestId: RuntimeRequestId,
  ) {
    const home = yield* spaces.homeThread(space);
    if (home === null) return;
    const key = questionKey(threadId, requestId);
    const { runs } = yield* threads.getThreadRecords(home, ["runs"], { runStatuses: ["queued"] });
    const queued = runs.find((run) => run.userMessageId === questionMessageId(key));
    if (queued === undefined) return;
    yield* threads.dispatch({
      type: "queued-run.cancel",
      commandId: CommandId.make(`server:space-question-cancel:${key}`),
      threadId: home,
      runId: queued.id,
    });
  });

  // Runs for every domain event; most return before any work is needed.
  const handle: SpaceReports["Service"]["handle"] = Effect.fnUntraced(
    function* (event) {
      if (event.type === "thread.created") {
        const launcher = event.payload.launchedFrom;
        if (launcher === undefined || launcher.environmentId !== undefined) return;
        return yield* joinLauncher(event.threadId, launcher.threadId);
      }
      if (
        event.type !== "run.created" &&
        !(event.type === "runtime-request.updated" && event.payload.kind === "user_input")
      ) {
        return;
      }
      const space = yield* spaces.spaceOf(event.threadId);
      if (space === null) return;
      if (event.type === "run.created")
        return yield* reportEnd(space, event.threadId, event.payload);
      yield* event.payload.status === "pending"
        ? reportQuestion(space, event.threadId, event.payload.id)
        : dropQuestion(space, event.threadId, event.payload.id);
    },
    (effect, event) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Reporting to a space failed", {
            eventType: event.type,
            threadId: event.threadId,
            cause,
          }),
        ),
      ),
  );

  const catchUp = Effect.gen(function* () {
    if ((yield* sql`SELECT 1 FROM spaces LIMIT 1`).length === 0) return;
    const launched = yield* sql<{ readonly threadId: ThreadId; readonly launcherId: ThreadId }>`
      SELECT thread_id AS "threadId",
        json_extract(payload_json, '$.launchedFrom.threadId') AS "launcherId"
      FROM orchestration_v2_projection_threads
      WHERE json_extract(payload_json, '$.launchedFrom.threadId') IS NOT NULL
        AND json_extract(payload_json, '$.launchedFrom.environmentId') IS NULL
        AND thread_id NOT IN (SELECT thread_id FROM space_threads)
      ORDER BY created_at, thread_id
    `;
    yield* Effect.forEach(launched, (row) => joinLauncher(row.threadId, row.launcherId), {
      discard: true,
    });
    const members = yield* sql<{ readonly threadId: ThreadId; readonly space: ProjectId }>`
      SELECT member.thread_id AS "threadId", member.space_project_id AS "space"
      FROM space_threads AS member
      JOIN spaces ON spaces.project_id = member.space_project_id
      JOIN orchestration_v2_projection_threads AS thread ON thread.thread_id = member.thread_id
      WHERE json_extract(thread.payload_json, '$.deletedAt') IS NULL
    `;
    yield* Effect.forEach(
      members,
      ({ threadId, space }) =>
        Effect.gen(function* () {
          const { runs, runtimeRequests } = yield* threads.getThreadRecords(
            threadId,
            ["runs", "runtimeRequests"],
            {
              runStatuses: [...ThreadManagement.ACTIVE_RUN_STATUSES, "queued"],
              runtimeRequestStatuses: ["pending"],
            },
          );
          yield* Effect.forEach(runs, (run) => reportEnd(space, threadId, run), { discard: true });
          yield* Effect.forEach(
            runtimeRequests.filter((request) => request.kind === "user_input"),
            (request) => reportQuestion(space, threadId, request.id),
            { discard: true },
          );
        }).pipe(Effect.ignoreCause({ log: true })),
      { discard: true },
    );
  }).pipe(Effect.ignoreCause({ log: true }));

  const start: SpaceReports["Service"]["start"] = Effect.fn("SpaceReports.start")(function* () {
    yield* forkParked(Stream.runForEach(threads.streamReactorEvents("lifecycle"), handle));
    yield* forkParked(catchUp);
  });

  return SpaceReports.of({ start, handle, catchUp });
});

export const layer = Layer.effect(SpaceReports, make);
