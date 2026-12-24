import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Result from "effect/Result";
import * as TestClock from "effect/testing/TestClock";

import * as NpmRelease from "./npmRelease.ts";

const nightly = "0.1.5-nightly.20261030.1";

const makeService = (respond: (url: URL) => Response) => {
  const urls: string[] = [];
  const http = HttpClient.make((request, url) => {
    urls.push(url.toString());
    return Effect.succeed(HttpClientResponse.fromWeb(request, respond(url)));
  });
  return NpmRelease.make().pipe(
    Effect.provideService(HttpClient.HttpClient, http),
    Effect.map((service) => ({ service, urls })),
  );
};

const releasePages =
  (...pages: ReadonlyArray<ReadonlyArray<object>>) =>
  (url: URL) =>
    Response.json(pages[Number(url.searchParams.get("page")) - 1] ?? []);

it.effect("finds releases in the fork's GitHub releases, never on npm", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(
      releasePages(
        [{ tag_name: "v0.3.0", draft: true }, { tag_name: `v${nightly}` }],
        [{ tag_name: "v0.1.4" }],
      ),
    );
    expect(yield* service.get({ spec: "nightly" })).toEqual({ version: nightly });
    expect(yield* service.get({ spec: "latest" })).toEqual({ version: "0.1.4" });
    expect(yield* service.get({ spec: "0.1.4" })).toEqual({ version: "0.1.4" });
    expect(yield* service.get({ spec: "0.3.0" })).toBeNull();
    for (const url of urls) {
      expect(url).toContain("https://api.github.com/repos/jamesxujoy/t3code/releases?");
    }
  }),
);

it.effect("reports a repository without releases as unpublished, and caches the answer", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(releasePages());
    expect(yield* service.get({ spec: "latest" })).toBeNull();
    expect(yield* service.get({ spec: "latest" })).toBeNull();
    expect(urls).toHaveLength(1);
    yield* TestClock.adjust("1 minute");
    yield* service.get({ spec: "latest" });
    expect(urls).toHaveLength(2);
  }),
);

it.effect("fails on an unreadable response and retries instead of caching it", () =>
  Effect.gen(function* () {
    let calls = 0;
    const { service } = yield* makeService(() => {
      calls += 1;
      return calls === 1
        ? new Response("rate limited", { status: 403 })
        : Response.json([{ tag_name: "v0.1.4" }]);
    });
    expect(Result.isFailure(yield* service.get({ spec: "latest" }).pipe(Effect.result))).toBe(true);
    expect(yield* service.get({ spec: "latest" })).toEqual({ version: "0.1.4" });
  }),
);

it.effect("gives up on a stalled response", () =>
  Effect.gen(function* () {
    const { service } = yield* makeService(() => new Response(new ReadableStream()));
    const stalled = yield* service.get({ spec: "latest" }).pipe(Effect.result, Effect.forkChild);
    yield* TestClock.adjust("15 seconds");
    expect(Result.isFailure(yield* Fiber.join(stalled))).toBe(true);
  }),
);

it.effect("rejects invalid specs before any request", () =>
  Effect.gen(function* () {
    const { service, urls } = yield* makeService(releasePages());
    const result = yield* service
      .get({ spec: "--registry=https://example.com" })
      .pipe(Effect.result);
    expect(Result.isFailure(result)).toBe(true);
    expect(urls).toEqual([]);
  }),
);
