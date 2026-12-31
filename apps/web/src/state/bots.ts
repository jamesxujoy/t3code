import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { findBotAtPath, isBotProject } from "@t3tools/client-runtime/state/bots";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { environmentProjects } from "./projects";
import { serverEnvironment } from "./server";

/** Whether a project folder is a bot's, keyed by `environmentId\0path`. */
export const isBotFolderAtom = Atom.family((key: string) =>
  Atom.make((get): boolean => {
    const separator = key.indexOf("\u0000");
    const botsRoot = get(
      serverEnvironment.configValueAtom(key.slice(0, separator) as EnvironmentId),
    )?.botsRoot;
    return isBotProject({ workspaceRoot: key.slice(separator + 1) }, botsRoot);
  }).pipe(Atom.withLabel("is-bot-folder")),
);

/**
 * Every bot's `environmentId:projectId`, one per line: a string, so readers only update when the
 * bots change, not with every project or server config.
 */
export const botProjectKeysAtom = Atom.make((get) =>
  get(environmentProjects.projectsAtom)
    .filter((project) =>
      get(isBotFolderAtom(`${project.environmentId}\u0000${project.workspaceRoot}`)),
    )
    .map((project) => `${project.environmentId}:${project.id}`)
    .join("\n"),
).pipe(Atom.withLabel("bot-project-keys"));

/** `botProjectKeysAtom` for the projects that hold a space's main chat. */
export const spaceProjectKeysAtom = Atom.make((get) =>
  get(environmentProjects.projectsAtom)
    .filter((project) =>
      isBotProject(
        project,
        get(serverEnvironment.configValueAtom(project.environmentId))?.spacesRoot,
      ),
    )
    .map((project) => `${project.environmentId}:${project.id}`)
    .join("\n"),
).pipe(Atom.withLabel("space-project-keys"));

const botNamesAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get): string =>
    JSON.stringify(
      get(environmentProjects.projectsAtom)
        .filter(
          (project) =>
            project.environmentId === environmentId &&
            get(isBotFolderAtom(`${environmentId}\u0000${project.workspaceRoot}`)),
        )
        .map((bot) => [normalizeProjectPathForComparison(bot.workspaceRoot), bot.title]),
    ),
  ),
);

/**
 * Names a bot by its folder, for text that cannot hold a chip. The function only changes when a
 * bot does, since the names pass through a string.
 */
export const botNameLookupAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) => {
    const names = new Map(JSON.parse(get(botNamesAtom(environmentId))) as Array<[string, string]>);
    return (path: string) => names.get(normalizeProjectPathForComparison(path));
  }).pipe(Atom.withLabel("bot-name-lookup")),
);

/** The bot whose folder this is, keyed by `environmentId\0path`. */
export const botAtPathAtom = Atom.family((key: string) =>
  Atom.make((get): EnvironmentProject | null => {
    const separator = key.indexOf("\u0000");
    const environmentId = key.slice(0, separator) as EnvironmentId;
    const path = key.slice(separator + 1);
    if (!environmentId) return null;
    const botsRoot = get(serverEnvironment.configValueAtom(environmentId))?.botsRoot;
    // Most links are not to a bot, so they do not follow the project list.
    if (!isBotProject({ workspaceRoot: path }, botsRoot)) return null;
    return findBotAtPath(
      get(environmentProjects.projectsAtom).filter(
        (project) => project.environmentId === environmentId,
      ),
      botsRoot,
      path,
    );
  }).pipe(Atom.withLabel("bot-at-path")),
);
