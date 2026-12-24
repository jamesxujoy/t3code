import { deriveThreadTitleSeed } from "@t3tools/client-runtime/operations";
import { findBotAtPath } from "@t3tools/client-runtime/state/bots";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import type { Element, Nodes } from "hast";
import { expect, it } from "vite-plus/test";

import { wordsHast } from "../markdown/wordsHast";
import {
  normalizeMarkdownLinkHrefKey,
  resolveMarkdownFileLinkMeta,
  rewriteMarkdownFileUriHref,
} from "../markdown-links";

const findLink = (node: Nodes): Element | undefined =>
  node.type === "element" && node.tagName === "a"
    ? node
    : "children" in node
      ? node.children.map((child) => findLink(child as Nodes)).find((link) => link !== undefined)
      : undefined;

/** The path a sent message's link chip gets for a folder mentioned in the composer. */
function renderedPath(folder: string) {
  const link = findLink(
    wordsHast(`${serializeComposerFileLink(folder)} hi`, {
      math: false,
      breaks: true,
      escapeHtml: true,
      insights: false,
      extensions: { userMessage: true },
    }),
  );
  const href = String(link?.properties.href);
  return resolveMarkdownFileLinkMeta(
    normalizeMarkdownLinkHrefKey(rewriteMarkdownFileUriHref(href) ?? href),
  )?.filePath;
}

it.each([
  ["/home/me/.t3/bots", "/home/me/.t3/bots/bot-7298ad23"],
  [String.raw`C:\Users\Jane Doe\.t3\bots`, String.raw`C:\Users\Jane Doe\.t3\bots\bot-7298ad23`],
])("finds the bot a sent message mentions under %s", (botsRoot, workspaceRoot) => {
  const bot = { workspaceRoot };
  const path = renderedPath(workspaceRoot);
  expect(findBotAtPath([bot], botsRoot, path!), path).toBe(bot);
  expect(findBotAtPath([bot], botsRoot, `${path}/SOUL.md`)).toBeNull();
});

it("names a mentioned bot in a thread's title, and other files by their file name", () => {
  const folder = "/home/me/.t3/bots/bot-7298ad23";
  const text = `${serializeComposerFileLink(folder)} review ${serializeComposerFileLink("src/a.ts")}`;
  const nameOf = (path: string) => (path === folder ? "产品经理" : undefined);
  expect(deriveThreadTitleSeed({ text, attachments: [], nameOf })).toBe("产品经理 review a.ts");
});
