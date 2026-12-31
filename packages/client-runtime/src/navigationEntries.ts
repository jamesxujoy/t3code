import { msg } from "gt-i18n";

export const OPTIONAL_NAVIGATION_ENTRIES = [
  "spaces",
  "bots",
  "pullRequests",
  "issues",
  "usage",
] as const;

export const NAVIGATION_ENTRY_LABELS = {
  spaces: msg("Spaces"),
  bots: msg("Bots"),
  pullRequests: msg("Pull requests"),
  issues: msg({ context: "sidebar link to the list of issues" })`Issues`,
  usage: msg("Usage"),
};
