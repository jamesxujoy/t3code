import { useAtomValue } from "@effect/atom-react";
import { T } from "gt-react";

import { isBotFolderAtom } from "../state/bots";
import type { ProjectFaviconProject } from "./ProjectFavicon";

/** A project's folder where a list tells projects apart by it; a bot is only called a bot. */
export function ProjectPathText(props: {
  readonly project: Pick<ProjectFaviconProject, "environmentId" | "workspaceRoot">;
}) {
  const { environmentId, workspaceRoot } = props.project;
  const isBot = useAtomValue(isBotFolderAtom(`${environmentId}\u0000${workspaceRoot}`));
  return isBot ? <T>Bot</T> : workspaceRoot;
}
