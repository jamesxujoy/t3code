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
