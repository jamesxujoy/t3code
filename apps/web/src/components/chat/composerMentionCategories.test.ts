import { expect, it } from "vite-plus/test";

import {
  moveMentionCategory,
  resolveMentionCategoryOrder,
  stepMentionCategory,
} from "./composerMentionCategories";

const defaults = resolveMentionCategoryOrder([]);

it("keeps a saved order, drops unknown tabs, and places tabs it never mentions", () => {
  expect(resolveMentionCategoryOrder(["files", "retired", "all", "files"])).toEqual([
    "files",
    "all",
    "bots",
    "threads",
    "projects",
    "models",
    "machines",
  ]);
});

it("saves a move, and nothing once the order is back to the default", () => {
  const moved = moveMentionCategory(defaults, "files", "all");
  expect(resolveMentionCategoryOrder(moved)[0]).toBe("files");
  expect(moveMentionCategory(resolveMentionCategoryOrder(moved), "files", "machines")).toEqual([]);
});

it("steps through the shown tabs and wraps", () => {
  const shown = ["all", "bots", "files"] as const;
  expect(stepMentionCategory(shown, "all", 1)).toBe("bots");
  expect(stepMentionCategory(shown, "files", 1)).toBe("all");
  expect(stepMentionCategory(shown, "all", -1)).toBe("files");
});
