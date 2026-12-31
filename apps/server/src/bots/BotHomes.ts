import { botHomeThreadId } from "@t3tools/shared/botHome";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  BotCreateInput,
  BotCreateResult,
  BotOpenHomeResult,
} from "@t3tools/contracts/project";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as HomeProjects from "../homes/HomeProjects.ts";
import * as ProjectService from "../project/ProjectService.ts";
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

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const path = yield* Path.Path;
  const projects = yield* ProjectService.ProjectService;
  const homes = yield* HomeProjects.HomeProjects;

  const root = resolveBotsRoot(path, config.baseDir);

  const create: BotHomes["Service"]["create"] = Effect.fn("BotHomes.create")(function* (input) {
    return yield* homes
      .create({
        kind: "bot",
        root,
        name: input.name,
        icon: { kind: "lucide", name: "bot", color: "violet" },
        folders: ["memory"],
        files: newBotFiles({ name: input.name, purpose: input.purpose ?? "" }),
      })
      .pipe(Effect.mapError((cause) => new BotCreateError({ folder: root, cause })));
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
      const threadId = yield* homes
        .openThread(project, botHomeThreadId)
        .pipe(Effect.mapError((cause) => failed(cause.message)(cause)));
      return { threadId };
    },
  );

  return BotHomes.of({ root, create, openHome });
});

export const layer = Layer.effect(BotHomes, make);
