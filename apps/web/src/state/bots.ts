import { findBotAtPath, isBotProject } from "@t3tools/client-runtime/state/bots";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { environmentProjects } from "./projects";
import { serverEnvironment } from "./server";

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
