import { isPublicFaviconHost } from "./hostClassification.ts";

/**
 * The page's own icon, for hosts on this machine or a private network only. Fetching one from a
 * public site, or from an icon service, would tell it which pages come up in a conversation.
 */
function privateHostFaviconUrl(rawUrl: string): string | null {
  if (!rawUrl || rawUrl.length > 4096) return null;
  try {
    const pageUrl = new URL(rawUrl);
    if (pageUrl.protocol !== "http:" && pageUrl.protocol !== "https:") return null;
    if (isPublicFaviconHost(pageUrl.hostname)) return null;
    return new URL("/favicon.ico", pageUrl.origin).href;
  } catch {
    return null;
  }
}

const inlineFaviconUrl = (rawUrl: string | undefined): string | null =>
  rawUrl?.startsWith("data:") ? rawUrl : null;

/** An icon that can be shown without contacting a third party, or null. */
export function toolActivityFaviconUrl(
  icon: {
    readonly pageUrl: string;
    readonly faviconUrl?: string | undefined;
    readonly faviconUrlDark?: string | undefined;
  },
  appearance: "light" | "dark",
): string | null {
  return (
    (appearance === "dark" ? inlineFaviconUrl(icon.faviconUrlDark) : null) ??
    inlineFaviconUrl(icon.faviconUrl) ??
    privateHostFaviconUrl(icon.pageUrl)
  );
}
