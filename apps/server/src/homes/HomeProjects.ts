import { CommandId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { Project } from "@t3tools/contracts/project";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import {
  resolveProjectProviderInstanceEnabled,
  type ServerSettings as ServerSettingsValues,
} from "@t3tools/contracts/settings";
import { newProjectFolderName } from "@t3tools/shared/path";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";

export class HomeCreateError extends Schema.TaggedError<HomeCreateError>()("HomeCreateError", {
  folder: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Failed to create ${this.folder}.`;
  }
}

export class HomeOpenError extends Schema.TaggedError<HomeOpenError>()("HomeOpenError", {
  projectId: ProjectId,
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

/** The id of a home's nth lasting thread. */
export type HomeThreadId = (projectId: string, generation: number) => string;

/**
 * Projects whose folder T3 Code makes for an agent to live in, each with one lasting thread. Bots
 * and spaces are both built from these.
 *
 * The folder is deliberately not a Git repository: a thread there could otherwise start in a
 * worktree and write its memory to a copy that is later thrown away.
 */
export class HomeProjects extends Context.Service<
  HomeProjects,
  {
    readonly create: (input: {
      readonly kind: "bot" | "space";
      readonly root: string;
      readonly name: string;
      readonly icon: NonNullable<Project["projectIcon"]>;
      readonly folders: ReadonlyArray<string>;
      readonly files: ReadonlyArray<readonly [relativePath: string, contents: string]>;
    }) => Effect.Effect<
      { readonly projectId: ProjectId; readonly workspaceRoot: string },
      HomeCreateError
    >;
    /** The current lasting thread, or null when it has none or it was archived or deleted. */
    readonly currentThread: (
      projectId: ProjectId,
      homeThreadId: HomeThreadId,
    ) => Effect.Effect<ThreadId | null, HomeOpenError>;
    /**
     * The home's one lasting thread, made when it has none. Archiving or deleting it retires it, so
     * the next open starts another with the same files.
     */
    readonly openThread: (
      project: Project,
      homeThreadId: HomeThreadId,
    ) => Effect.Effect<ThreadId, HomeOpenError>;
  }
>()("t3/homes/HomeProjects") {}

/** Most people never choose a default model; the composer starts them on a ready provider too. */
const firstReadyModel = (
  providers: ReadonlyArray<ServerProvider>,
  settings: ServerSettingsValues,
  projectId: ProjectId,
): ModelSelection | null => {
  for (const provider of providers) {
    if (
      provider.status !== "ready" ||
      !provider.enabled ||
      !provider.installed ||
      provider.auth.status === "unauthenticated" ||
      !isProviderAvailable(provider) ||
      !resolveProjectProviderInstanceEnabled(settings, projectId, provider.instanceId)
    )
      continue;
    const model = provider.models.find((entry) => entry.isDefault) ?? provider.models[0];
    if (model) return { instanceId: provider.instanceId, model: model.slug };
  }
  return null;
};

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const random = yield* SecureRandom.SecureRandom;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const settings = yield* ServerSettings.ServerSettingsService;

  const create: HomeProjects["Service"]["create"] = Effect.fn("HomeProjects.create")(
    function* (input) {
      const failed = (cause: unknown) => new HomeCreateError({ folder: input.root, cause });
      const id = yield* random.uuidV4().pipe(Effect.mapError(failed));
      // Names repeat and may have no Latin letters, so part of the id keeps folders apart.
      const slug = newProjectFolderName(input.name);
      const workspaceRoot = path.join(
        input.root,
        `${slug === "project" ? input.kind : slug}-${id.slice(0, 8)}`,
      );

      yield* fileSystem
        .makeDirectory(input.root, { recursive: true })
        .pipe(Effect.mapError(failed));
      // Not recursive: an existing folder fails here, before the cleanup below could remove it.
      yield* fileSystem.makeDirectory(workspaceRoot).pipe(Effect.mapError(failed));

      return yield* Effect.gen(function* () {
        yield* Effect.forEach(
          input.files,
          ([relativePath, contents]) =>
            fileSystem.writeFileString(path.join(workspaceRoot, relativePath), contents),
          { discard: true },
        );
        yield* Effect.forEach(
          [...input.folders, ".agents/skills", ".claude"],
          (folder) =>
            fileSystem.makeDirectory(path.join(workspaceRoot, folder), { recursive: true }),
          { discard: true },
        );
        // Claude Code looks for skills in its own folder. Windows may refuse links; AGENTS.md still
        // names the shared folder there.
        yield* fileSystem
          .symlink(
            path.join("..", ".agents", "skills"),
            path.join(workspaceRoot, ".claude", "skills"),
          )
          .pipe(Effect.ignore);
        const project = yield* projects.create({
          commandId: CommandId.make(`${input.kind}:${id}`),
          projectId: ProjectId.make(id),
          title: input.name,
          workspaceRoot,
        });
        // Only looks: the home works without it.
        yield* projects
          .update({
            commandId: CommandId.make(`${input.kind}-icon:${id}`),
            projectId: project.id,
            projectIcon: input.icon,
          })
          .pipe(Effect.ignore({ log: true }));
        return { projectId: project.id, workspaceRoot };
      }).pipe(
        Effect.onError(() =>
          // An interrupt can land after the project committed; its folder must stay then.
          projects.getByWorkspaceRoot(workspaceRoot, { includeDeleted: true }).pipe(
            Effect.flatMap((owner) =>
              Option.isNone(owner)
                ? fileSystem.remove(workspaceRoot, { recursive: true })
                : Effect.void,
            ),
            Effect.ignoreCause,
          ),
        ),
        Effect.mapError(failed),
      );
    },
  );

  /** The current thread, or the first id still free for a new one. */
  const locate = Effect.fnUntraced(function* (projectId: ProjectId, homeThreadId: HomeThreadId) {
    for (let generation = 1; ; generation++) {
      const threadId = ThreadId.make(homeThreadId(projectId, generation));
      const shell = yield* threads
        .getThreadShell(threadId)
        .pipe(
          Effect.mapError(
            (cause) =>
              new HomeOpenError({ projectId, reason: "Could not read the home thread.", cause }),
          ),
        );
      if (shell !== null) {
        if (shell.deletedAt === null && shell.archivedAt === null)
          return { threadId, exists: true };
        continue;
      }
      // A purged thread leaves its receipt, and its id cannot be launched again.
      if (yield* threads.hasAcceptedReceipt(CommandId.make(threadId))) continue;
      return { threadId, exists: false };
    }
  });

  const currentThread: HomeProjects["Service"]["currentThread"] = (projectId, homeThreadId) =>
    locate(projectId, homeThreadId).pipe(
      Effect.map(({ threadId, exists }) => (exists ? threadId : null)),
    );

  const openThread: HomeProjects["Service"]["openThread"] = Effect.fn("HomeProjects.openThread")(
    function* (project, homeThreadId) {
      const projectId = project.id;
      const failed = (reason: string) => (cause: unknown) =>
        new HomeOpenError({ projectId, reason, cause });
      // The derived id makes two clients opening at once ask for the same thread.
      const { threadId, exists } = yield* locate(projectId, homeThreadId);
      if (exists) return threadId;
      const current = yield* settings.getSettings.pipe(
        Effect.mapError(failed("Could not read settings.")),
      );
      const defaults = resolveProjectSettings(current, projectId, project).settings;
      const available = yield* providers.getProviders;
      const modelSelection = resolveNewThreadModelSelection({
        defaultSelection:
          defaults.defaultModelSelection ?? firstReadyModel(available, defaults, projectId),
        fallbackSelection: defaults.fallbackModelSelection,
        providers: available,
        settings: defaults,
        projectId,
        now: DateTime.toEpochMillis(yield* DateTime.now),
      }).selection;
      if (!modelSelection) {
        return yield* new HomeOpenError({
          projectId,
          reason: "No model is available. Set up a provider in Settings, then try again.",
        });
      }
      yield* launches
        .launch({
          commandId: CommandId.make(threadId),
          threadId,
          projectId,
          title: project.title,
          titleRenamed: true,
          modelSelection,
          runtimeMode: defaults.defaultRuntimeMode,
          interactionMode: "default",
          workspaceStrategy: { type: "root" },
          createdBy: "user",
          creationSource: "server",
        })
        .pipe(Effect.mapError(failed("Could not start the home thread.")));
      return threadId;
    },
  );

  return HomeProjects.of({ create, currentThread, openThread });
});

export const layer = Layer.effect(HomeProjects, make);
