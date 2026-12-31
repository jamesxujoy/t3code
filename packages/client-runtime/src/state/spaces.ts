import type { Space } from "@t3tools/contracts/space";

import type { EnvironmentThreadShell } from "./models.ts";
import { resolveThreadListStatus } from "./threadStatus.ts";

export type SpaceThreadGroup = "needsYou" | "working" | "idle";

const groupOf = (thread: EnvironmentThreadShell): SpaceThreadGroup => {
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "failed":
    case "limited":
      return "needsYou";
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    case "connecting":
    case "reconnecting":
    case "offline":
    case "ready":
      return "idle";
  }
};

/** A space's threads by what they need, each group newest first. Archived threads are left out. */
export function groupSpaceThreads(
  space: Pick<Space, "threadIds">,
  /** The threads of the space's own environment. */
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<{
  readonly group: SpaceThreadGroup;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}> {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  const members = [...space.threadIds].reverse().flatMap((id) => {
    const thread = byId.get(id);
    return thread === undefined || thread.archivedAt !== null ? [] : [thread];
  });
  return (["needsYou", "working", "idle"] as const).flatMap((group) => {
    const inGroup = members.filter((thread) => groupOf(thread) === group);
    return inGroup.length === 0 ? [] : [{ group, threads: inGroup }];
  });
}
