import { isSameOrInsideProjectPath, normalizeProjectPathForComparison } from "@t3tools/shared/path";

/** Bots are the projects a server keeps under its bots folder; see `BotHomes` on the server. */
export function isBotProject(
  project: { readonly workspaceRoot: string },
  botsRoot: string | null | undefined,
): boolean {
  return botsRoot != null && isSameOrInsideProjectPath(botsRoot, project.workspaceRoot);
}

/**
 * The bot whose folder is `path`. Takes any spelling of the path: a rendered link to a Windows
 * folder has forward slashes where the project has backslashes.
 */
export function findBotAtPath<Project extends { readonly workspaceRoot: string }>(
  projects: ReadonlyArray<Project>,
  botsRoot: string | null | undefined,
  path: string,
): Project | null {
  if (!isBotProject({ workspaceRoot: path }, botsRoot)) return null;
  const key = normalizeProjectPathForComparison(path);
  return (
    projects.find((project) => normalizeProjectPathForComparison(project.workspaceRoot) === key) ??
    null
  );
}
