import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  Space,
  SpaceCreateInput,
  SpaceCreateResult,
  SpaceList,
  SpaceOpenHomeResult,
  SpaceUpdateInput,
} from "@t3tools/contracts/space";
import { spaceHomeThreadId } from "@t3tools/shared/botHome";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import * as HomeProjects from "../homes/HomeProjects.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { newSpaceFiles, spaceFile } from "./spaceFiles.ts";

export class SpaceError extends Schema.TaggedError<SpaceError>()("SpaceError", {
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

const failed = (reason: string) => (cause: unknown) => new SpaceError({ reason, cause });

/**
 * A space is a home project (its main chat, memory and settings) plus a record of its goal, its code
 * projects and the threads started from it. Deleting the home project deletes the space.
 */
export class Spaces extends Context.Service<
  Spaces,
  {
    readonly root: string;
    readonly subscribeList: () => Stream.Stream<SpaceList, SpaceError>;
    readonly create: (input: SpaceCreateInput) => Effect.Effect<SpaceCreateResult, SpaceError>;
    readonly update: (input: SpaceUpdateInput) => Effect.Effect<void, SpaceError>;
    readonly openHome: (projectId: ProjectId) => Effect.Effect<SpaceOpenHomeResult, SpaceError>;
    /** The main chat reports go to; null when it is archived or deleted until the next open. */
    readonly homeThread: (projectId: ProjectId) => Effect.Effect<ThreadId | null, SpaceError>;
    /** The space a thread was started from. The main chat itself belongs to none. */
    readonly spaceOf: (threadId: ThreadId) => Effect.Effect<ProjectId | null, SpaceError>;
    /** Adds a thread to its launcher's space, if the launcher has one. */
    readonly join: (input: {
      readonly threadId: ThreadId;
      readonly launcher: { readonly threadId: ThreadId; readonly projectId: ProjectId };
    }) => Effect.Effect<void, SpaceError>;
  }
>()("t3/spaces/Spaces") {}

const ProjectIds = Schema.fromJsonString(Schema.Array(Schema.String));
const encodeProjectIds = Schema.encodeSync(ProjectIds);
const decodeProjectIds = Schema.decodeUnknownEffect(ProjectIds);

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const homes = yield* HomeProjects.HomeProjects;
  const projects = yield* ProjectService.ProjectService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const changes = yield* PubSub.sliding<void>(1);

  // Not a numbered migration: this fork's number would hide the upstream migration that takes it.
  yield* sql`
    CREATE TABLE IF NOT EXISTS spaces (
      project_id TEXT PRIMARY KEY,
      goal TEXT NOT NULL,
      project_ids TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `.pipe(Effect.orDie);
  yield* sql`
    CREATE TABLE IF NOT EXISTS space_threads (
      thread_id TEXT PRIMARY KEY,
      space_project_id TEXT NOT NULL,
      joined_at TEXT NOT NULL
    )
  `.pipe(Effect.orDie);

  const root = path.resolve(config.baseDir, "spaces");
  const changed = PubSub.publish(changes, undefined);

  const readSpaces = Effect.fnUntraced(
    function* () {
      const rows = yield* sql<{ readonly projectId: ProjectId; goal: string; projectIds: string }>`
        SELECT project_id AS "projectId", goal, project_ids AS "projectIds"
        FROM spaces ORDER BY created_at, project_id
      `;
      const members = yield* sql<{ readonly threadId: ThreadId; readonly projectId: ProjectId }>`
        SELECT thread_id AS "threadId", space_project_id AS "projectId"
        FROM space_threads ORDER BY joined_at, thread_id
      `;
      const threadIds = Map.groupBy(members, (member) => member.projectId);
      return yield* Effect.forEach(rows, (row) =>
        decodeProjectIds(row.projectIds).pipe(
          Effect.map((projectIds): Space => ({
            projectId: row.projectId,
            goal: row.goal,
            projectIds: projectIds as ReadonlyArray<string> as ReadonlyArray<ProjectId>,
            threadIds: (threadIds.get(row.projectId) ?? []).map((member) => member.threadId),
          })),
        ),
      );
    },
    Effect.mapError(failed("Could not read the spaces.")),
  );

  const readSpace = Effect.fnUntraced(function* (projectId: ProjectId) {
    const space = (yield* readSpaces()).find((candidate) => candidate.projectId === projectId);
    const project = Option.getOrUndefined(
      yield* projects.getById(projectId).pipe(Effect.mapError(failed("Could not read the space."))),
    );
    if (space === undefined || project === undefined) {
      return yield* new SpaceError({ reason: "This space no longer exists." });
    }
    return { space, project };
  });

  const writeSpaceFile = Effect.fn("Spaces.writeSpaceFile")(
    function* (projectId: ProjectId) {
      const { space, project } = yield* readSpace(projectId);
      const code = yield* Effect.forEach(space.projectIds, (id) => projects.getById(id));
      const titles = yield* threads.getThreadTitles(space.threadIds);
      yield* fileSystem.writeFileString(
        path.join(project.workspaceRoot, "SPACE.md"),
        spaceFile({
          name: project.title,
          goal: space.goal,
          projects: code.flatMap(Option.toArray),
          threads: space.threadIds.flatMap((id) => {
            const title = titles[id];
            return title === undefined ? [] : [{ id, title }];
          }),
        }),
      );
    },
    Effect.mapError((cause) =>
      cause._tag === "SpaceError" ? cause : failed("Could not write the space's files.")(cause),
    ),
  );

  const create: Spaces["Service"]["create"] = Effect.fn("Spaces.create")(function* (input) {
    const { projectId } = yield* homes
      .create({
        kind: "space",
        root,
        name: input.name,
        icon: { kind: "lucide", name: "layers", color: "blue" },
        folders: ["memory"],
        files: newSpaceFiles,
      })
      .pipe(Effect.mapError(failed("Could not create the space.")));
    const now = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO spaces (project_id, goal, project_ids, created_at)
      VALUES (${projectId}, ${input.goal}, ${encodeProjectIds(input.projectIds)}, ${now})
    `.pipe(Effect.mapError(failed("Could not save the space.")));
    yield* changed;
    return { projectId };
  }, Effect.uninterruptible);

  const update: Spaces["Service"]["update"] = Effect.fn("Spaces.update")(function* (input) {
    yield* readSpace(input.projectId);
    yield* sql`
      UPDATE spaces SET goal = ${input.goal}, project_ids = ${encodeProjectIds(input.projectIds)}
      WHERE project_id = ${input.projectId}
    `.pipe(Effect.mapError(failed("Could not save the space.")));
    yield* changed;
    yield* writeSpaceFile(input.projectId);
  });

  const openHome: Spaces["Service"]["openHome"] = Effect.fn("Spaces.openHome")(
    function* (projectId) {
      const { project } = yield* readSpace(projectId);
      yield* writeSpaceFile(projectId);
      const threadId = yield* homes
        .openThread(project, spaceHomeThreadId)
        .pipe(Effect.mapError((cause) => new SpaceError({ reason: cause.message, cause })));
      return { threadId };
    },
  );

  const homeThread: Spaces["Service"]["homeThread"] = (projectId) =>
    homes
      .currentThread(projectId, spaceHomeThreadId)
      .pipe(Effect.mapError(failed("Could not read the space's main chat.")));

  const spaceOf: Spaces["Service"]["spaceOf"] = (threadId) =>
    sql<{ readonly projectId: ProjectId }>`
      SELECT space_project_id AS "projectId" FROM space_threads WHERE thread_id = ${threadId}
    `.pipe(
      Effect.map((rows) => rows[0]?.projectId ?? null),
      Effect.mapError(failed("Could not read the thread's space.")),
    );

  const join: Spaces["Service"]["join"] = Effect.fn("Spaces.join")(function* (input) {
    const joinedAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO space_threads (thread_id, space_project_id, joined_at)
      SELECT ${input.threadId}, project_id, ${joinedAt} FROM spaces
      WHERE project_id = ${input.launcher.projectId} OR project_id IN (
        SELECT space_project_id FROM space_threads WHERE thread_id = ${input.launcher.threadId}
      )
      LIMIT 1
      ON CONFLICT (thread_id) DO NOTHING
    `.pipe(Effect.mapError(failed("Could not add the thread to its space.")));
    if ((yield* spaceOf(input.threadId)) !== null) yield* changed;
  });

  const list = readSpaces().pipe(Effect.map((spaces) => ({ spaces })));
  const subscribeList: Spaces["Service"]["subscribeList"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before reading to buffer concurrent changes.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.fromEffect(list),
          Stream.fromSubscription(subscription).pipe(Stream.mapEffect(() => list)),
        );
      }),
    );

  return Spaces.of({ root, subscribeList, create, update, openHome, homeThread, spaceOf, join });
});

export const layer = Layer.effect(Spaces, make);
