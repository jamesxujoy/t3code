import { CommandId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  BotCreateInput,
  BotCreateResult,
  BotOpenHomeResult,
} from "@t3tools/contracts/project";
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

import * as ServerConfig from "../config.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import { newBotFiles, resolveBotsRoot } from "./botFiles.ts";

export class BotCreateError extends Schema.TaggedError<BotCreateError>()("BotCreateError", {
  folder: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return `Failed to create the bot in ${this.folder}.`;
  }
}

export class BotHomeOpenError extends Schema.TaggedError<BotHomeOpenError>()("BotHomeOpenError", {
  projectId: ProjectId,
  reason: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.reason;
  }
}

/**
 * A bot is a project whose folder sits in `root` and holds its role, memory and skills. Threads,
 * models, permissions, schedules and deletion are the project's own, so bots add no stored state.
 *
 * The folder is deliberately not a Git repository: a thread there could otherwise start in a
 * worktree and write its memory to a copy that is later thrown away.
 */
export class BotHomes extends Context.Service<
  BotHomes,
  {
    readonly root: string;
    readonly create: (input: BotCreateInput) => Effect.Effect<BotCreateResult, BotCreateError>;
    /**
     * The bot's one lasting thread, made when it has none. Archiving or deleting it retires it, so
     * the next open starts another with the same memory.
     */
    readonly openHome: (projectId: ProjectId) => Effect.Effect<BotOpenHomeResult, BotHomeOpenError>;
  }
>()("t3/bots/BotHomes") {}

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
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const random = yield* SecureRandom.SecureRandom;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const settings = yield* ServerSettings.ServerSettingsService;

  const root = resolveBotsRoot(path, config.baseDir);

  const create: BotHomes["Service"]["create"] = Effect.fn("BotHomes.create")(function* (input) {
    const failed = (cause: unknown) => new BotCreateError({ folder: root, cause });
    const id = yield* random.uuidV4().pipe(Effect.mapError(failed));
    // Names repeat and may have no Latin letters, so part of the id keeps folders apart.
    const slug = newProjectFolderName(input.name);
    const workspaceRoot = path.join(root, `${slug === "project" ? "bot" : slug}-${id.slice(0, 8)}`);

    yield* fileSystem.makeDirectory(root, { recursive: true }).pipe(Effect.mapError(failed));
    // Not recursive: an existing folder fails here, before the cleanup below could remove it.
    yield* fileSystem.makeDirectory(workspaceRoot).pipe(Effect.mapError(failed));

    return yield* Effect.gen(function* () {
      yield* Effect.forEach(
        newBotFiles({ name: input.name, purpose: input.purpose ?? "" }),
        ([relativePath, contents]) =>
          fileSystem.writeFileString(path.join(workspaceRoot, relativePath), contents),
        { discard: true },
      );
      yield* Effect.forEach(
        ["memory", ".agents/skills", ".claude"],
        (folder) => fileSystem.makeDirectory(path.join(workspaceRoot, folder), { recursive: true }),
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
        commandId: CommandId.make(`bot:${id}`),
        projectId: ProjectId.make(id),
        title: input.name,
        workspaceRoot,
      });
      // Only looks: the bot works without it.
      yield* projects
        .update({
          commandId: CommandId.make(`bot-icon:${id}`),
          projectId: project.id,
          projectIcon: { kind: "lucide", name: "bot", color: "violet" },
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
  });

  const openHome: BotHomes["Service"]["openHome"] = Effect.fn("BotHomes.openHome")(
    function* (projectId) {
      const failed = (reason: string) => (cause: unknown) =>
        new BotHomeOpenError({ projectId, reason, cause });
      const project = Option.getOrUndefined(
        yield* projects.getById(projectId).pipe(Effect.mapError(failed("Could not read the bot."))),
      );
      if (project === undefined || path.dirname(project.workspaceRoot) !== root) {
        return yield* new BotHomeOpenError({ projectId, reason: "This bot no longer exists." });
      }
      // Counting up from a derived id finds the current home without storing it, and makes two
      // clients opening at once ask for the same thread.
      for (let generation = 1; ; generation++) {
        const id = `bot-home-${projectId}-${generation}`;
        const threadId = ThreadId.make(id);
        const shell = yield* threads
          .getThreadShell(threadId)
          .pipe(Effect.mapError(failed("Could not read the bot's home thread.")));
        if (shell !== null) {
          if (shell.deletedAt === null && shell.archivedAt === null) return { threadId };
          continue;
        }
        // A purged thread leaves its receipt, and its id cannot be launched again.
        if (yield* threads.hasAcceptedReceipt(CommandId.make(id))) continue;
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
          return yield* new BotHomeOpenError({
            projectId,
            reason:
              "No model is available. Set up a provider in Settings, then open the bot again.",
          });
        }
        yield* launches
          .launch({
            commandId: CommandId.make(id),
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
          .pipe(Effect.mapError(failed("Could not start the bot's home thread.")));
        return { threadId };
      }
    },
  );

  return BotHomes.of({ root, create, openHome });
});

export const layer = Layer.effect(BotHomes, make);
