import { arrayMove } from "@dnd-kit/sortable";
import { T, useGT, useMessages } from "gt-react";
import { type PointerEvent, useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { MENTION_CATEGORIES, type MentionCategoryId } from "./composerMentionCategories";

const DRAG_DISTANCE_PX = 4;

export interface ComposerMentionTabsModel {
  readonly categories: ReadonlyArray<MentionCategoryId>;
  readonly active: MentionCategoryId;
  readonly onSelect: (id: MentionCategoryId) => void;
  readonly onMove: (id: MentionCategoryId, target: MentionCategoryId) => void;
}

/**
 * The `@` menu's categories. Dragging one with a mouse or pen reorders them; the first opens by
 * default. dnd-kit is no use here: it clears the text selection as a drag starts, which takes the
 * caret from the composer and closes this menu.
 */
export function ComposerMentionTabs(props: ComposerMentionTabsModel) {
  const gt = useGT();
  const m = useMessages();
  const { active, categories } = props;
  const rowRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{ id: MentionCategoryId; startX: number } | null>(null);
  const suppressClickRef = useRef(false);
  const [drag, setDrag] = useState<{
    readonly id: MentionCategoryId;
    readonly order: ReadonlyArray<MentionCategoryId>;
  } | null>(null);
  const order = drag?.order ?? categories;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the tab chosen by keyboard in view when the row scrolls
  useEffect(() => {
    rowRef.current
      ?.querySelector(`[data-mention-category="${active}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, id: MentionCategoryId) => {
    suppressClickRef.current = false;
    // Touch scrolls the row.
    if (event.button !== 0 || event.pointerType === "touch") return;
    pressRef.current = { id, startX: event.clientX };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (!press || (!drag && Math.abs(event.clientX - press.startX) < DRAG_DISTANCE_PX)) return;
    suppressClickRef.current = true;
    // The tab goes after every other tab whose middle the pointer has passed.
    const others = order.filter((id) => id !== press.id);
    const index = others.filter((id) => {
      const rect = rowRef.current
        ?.querySelector(`[data-mention-category="${id}"]`)
        ?.getBoundingClientRect();
      return rect !== undefined && rect.left + rect.width / 2 < event.clientX;
    }).length;
    if (drag && order.indexOf(press.id) === index) return;
    setDrag({ id: press.id, order: arrayMove([...order], order.indexOf(press.id), index) });
  };
  const endDrag = (commit: boolean) => {
    pressRef.current = null;
    if (!drag) return;
    setDrag(null);
    const target = categories[drag.order.indexOf(drag.id)];
    if (commit && target !== undefined && target !== drag.id) props.onMove(drag.id, target);
  };

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            ref={rowRef}
            role="tablist"
            aria-label={gt`Mention categories`}
            className="flex shrink-0 gap-1 overflow-x-auto px-2 pt-2 pb-1 [scrollbar-width:none]"
          />
        }
      >
        {categories.map((id) => (
          <button
            key={id}
            data-mention-category={id}
            type="button"
            role="tab"
            // Focus stays in the composer, whose arrow keys switch tabs.
            tabIndex={-1}
            aria-selected={id === active}
            // Moving the element itself mid-drag would drop its pointer capture.
            style={{ order: order.indexOf(id) }}
            className={cn(
              "shrink-0 cursor-pointer rounded-md px-2 py-1 text-xs select-none",
              id === active
                ? "bg-accent font-medium text-foreground"
                : "text-secondary-label hover:text-foreground",
              id === drag?.id && "cursor-grabbing bg-accent text-foreground shadow-md",
            )}
            onPointerDown={(event) => onPointerDown(event, id)}
            onPointerMove={onPointerMove}
            onPointerUp={() => endDrag(true)}
            onPointerCancel={() => endDrag(false)}
            onClick={() => {
              if (!suppressClickRef.current) props.onSelect(id);
            }}
          >
            {m(MENTION_CATEGORIES.find((category) => category.id === id)!.label)}
          </button>
        ))}
      </TooltipTrigger>
      <TooltipPopup side="top">
        <T>Drag to reorder. The first one opens by default.</T>
      </TooltipPopup>
    </Tooltip>
  );
}
