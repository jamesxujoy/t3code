import { arrayMove } from "@dnd-kit/sortable";
import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg } from "gt-react";

/** The tabs of the `@` menu in their default order. */
export const MENTION_CATEGORIES = [
  { id: "all", label: msg({ context: "@ menu tab: every kind of result" })`All` },
  { id: "bots", label: msg("Bots") },
  { id: "threads", label: msg("Threads") },
  { id: "projects", label: msg("Projects") },
  { id: "models", label: msg("Models") },
  { id: "machines", label: msg({ context: "@ menu tab: other computers" })`Machines` },
  { id: "files", label: msg("Files") },
] as const;

export type MentionCategoryId = (typeof MENTION_CATEGORIES)[number]["id"];

const DEFAULT_ORDER = MENTION_CATEGORIES.map((category) => category.id);

/** Saved order first; a tab it never mentions, such as one added later, keeps its default neighbor. */
export function resolveMentionCategoryOrder(
  saved: ClientSettings["composerMentionOrder"],
): ReadonlyArray<MentionCategoryId> {
  const order = [
    ...new Set(
      saved.filter((id): id is MentionCategoryId =>
        DEFAULT_ORDER.includes(id as MentionCategoryId),
      ),
    ),
  ];
  DEFAULT_ORDER.forEach((id, index) => {
    if (order.includes(id)) return;
    const previous = DEFAULT_ORDER[index - 1];
    order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, id);
  });
  return order;
}

/** Moves a tab to where `target` is; an order equal to the default saves as `[]`. */
export function moveMentionCategory(
  order: ReadonlyArray<MentionCategoryId>,
  id: MentionCategoryId,
  target: MentionCategoryId,
): ClientSettings["composerMentionOrder"] {
  const next = arrayMove([...order], order.indexOf(id), order.indexOf(target));
  return next.join() === DEFAULT_ORDER.join() ? [] : next;
}

/** The tab `step` places over, wrapping at the ends. */
export function stepMentionCategory(
  shown: ReadonlyArray<MentionCategoryId>,
  active: MentionCategoryId,
  step: 1 | -1,
): MentionCategoryId {
  return shown[(shown.indexOf(active) + step + shown.length) % shown.length] ?? active;
}
