import { describe, expect, it } from "@effect/vitest";

import { toolActivityFaviconUrl } from "./favicon.ts";

describe("toolActivityFaviconUrl", () => {
  it("never points at a public site or an icon service", () => {
    expect(
      toolActivityFaviconUrl({ pageUrl: "https://example.com/docs/page?q=1" }, "light"),
    ).toBeNull();
    expect(
      toolActivityFaviconUrl(
        {
          pageUrl: "https://github.com/a/b",
          faviconUrl: "https://icons.example.com/a.png",
          faviconUrlDark: "https://icons.example.com/b.png",
        },
        "dark",
      ),
    ).toBeNull();
  });

  it("shows inline icons and those of local pages", () => {
    expect(
      toolActivityFaviconUrl(
        { pageUrl: "https://example.com", faviconUrl: "data:image/png;base64,AA==" },
        "dark",
      ),
    ).toBe("data:image/png;base64,AA==");
    expect(toolActivityFaviconUrl({ pageUrl: "http://localhost:5173/app" }, "light")).toBe(
      "http://localhost:5173/favicon.ico",
    );
  });
});
