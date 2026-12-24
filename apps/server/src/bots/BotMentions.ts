import { collectComposerInlineTokens } from "@t3tools/shared/composerInlineTokens";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ServerSettings from "../serverSettings.ts";
import { resolveBotsRoot } from "./botFiles.ts";

const INSTRUCTIONS = `The user mentioned the bots below. Each is a separate agent with its own role and memory. Unless the user is only talking about a bot, the mention asks you to start a thread with it, so have it do its part:
1. Call t3_thread_launch with its projectId, a short title, and its modelSelection when one is listed. If you already started a thread for it in this conversation, use t3_thread_send on that thread instead.
2. It cannot see this conversation or know your folder. In message, give the request, the context it needs, and the absolute path of your working folder. Ask it not to change files there unless the user wants that.
3. Call t3_thread_wait, then read its answer with t3_thread_read.
4. Pass its answer on under its name with the thread's link, then continue with your own part.
Do not answer in a bot's place or edit its folder. If it cannot be started, say so. If your working folder is a bot's folder, you are that bot: answer yourself.`;

/**
 * An @-mentioned bot reaches a prompt as a link to its folder, which any client can write. This
 * tells the agent that the folder is a bot and how to ask it.
 *
 * A reference, so the orchestration core keeps running without bots in tests.
 */
export class BotMentions extends Context.Reference<{
  /** `text` is what the provider gets for `message`; only the user's own words can call a bot. */
  readonly withInstructions: (
    message: { readonly text: string; readonly createdBy: string },
    text: string,
  ) => Effect.Effect<string>;
  /** Replaces each link to a bot with its name, for a model that only reads the text. */
  readonly withNames: (text: string) => Effect.Effect<string>;
}>("t3/bots/BotMentions", {
  defaultValue: () => ({
    withInstructions: (_message, text) => Effect.succeed(text),
    withNames: Effect.succeed,
  }),
}) {}

export const layer = Layer.effect(
  BotMentions,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const projects = yield* ProjectStore.ProjectStoreV2;
    const serverSettings = yield* ServerSettings.ServerSettingsService;
    const root = resolveBotsRoot(path, config.baseDir);

    // The added newline ends a mention that closes the text.
    const mentionsIn = (text: string) =>
      collectComposerInlineTokens(`${text}\n`).flatMap((token) => {
        if (token.type !== "mention" || !path.isAbsolute(token.value)) return [];
        const folder = path.resolve(token.value);
        return path.dirname(folder) === root
          ? [{ folder, start: token.start, end: token.end }]
          : [];
      });

    const withNames = Effect.fn("BotMentions.withNames")(
      function* (text: string) {
        const mentions = mentionsIn(text);
        if (mentions.length === 0) return text;
        const bots = yield* projects.list({
          workspaceRoots: [...new Set(mentions.map((mention) => mention.folder))],
        });
        let result = "";
        let cursor = 0;
        for (const { folder, start, end } of mentions) {
          const bot = bots.find((candidate) => candidate.workspaceRoot === folder);
          if (bot === undefined) continue;
          result += text.slice(cursor, start) + bot.title;
          cursor = end;
        }
        return result + text.slice(cursor);
      },
      (effect, text) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not name mentioned bots", cause).pipe(Effect.as(text)),
          ),
        ),
    );

    const withInstructions = Effect.fn("BotMentions.withInstructions")(
      function* (message: { readonly text: string; readonly createdBy: string }, text: string) {
        // A slash command would take the instructions as its arguments.
        if (message.createdBy !== "user" || message.text.trimStart().startsWith("/")) return text;
        const folders = new Set(mentionsIn(message.text).map((mention) => mention.folder));
        if (folders.size === 0) return text;
        const bots = yield* projects.list({ workspaceRoots: [...folders] });
        if (bots.length === 0) return text;
        const settings = yield* serverSettings.getSettings;
        const entries = bots.map((bot) => {
          const model = resolveProjectSettings(settings, bot.projectId, bot).settings
            .defaultModelSelection;
          return JSON.stringify({
            name: bot.title,
            projectId: bot.projectId,
            folder: bot.workspaceRoot,
            ...(model === null
              ? {}
              : { modelSelection: { instanceId: model.instanceId, model: model.model } }),
          }).replaceAll("<", "\\u003c");
        });
        return `${text}\n\n<t3_bots>\n${INSTRUCTIONS}\n${entries.join("\n")}\n</t3_bots>`;
      },
      (effect, _message, text) =>
        effect.pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not look up mentioned bots", cause).pipe(Effect.as(text)),
          ),
        ),
    );
    return { withInstructions, withNames };
  }),
);
