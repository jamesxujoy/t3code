import { isSameOrInsideProjectPath } from "@t3tools/shared/path";

/** Bots are the projects a server keeps under its bots folder; see `BotHomes` on the server. */
export function isBotProject(
  project: { readonly workspaceRoot: string },
  botsRoot: string | null | undefined,
): boolean {
  return botsRoot != null && isSameOrInsideProjectPath(botsRoot, project.workspaceRoot);
}
