import {
  ServerNpmReleaseError,
  ServerNpmReleaseInput,
  type ServerNpmRelease,
} from "@t3tools/contracts/server";
import { cliReleaseIndexPageUrl, newestCliReleaseVersion } from "@t3tools/shared/cliRelease";
import * as Cache from "effect/Cache";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";

const MAX_PAGES = 10;
const decodeInput = Schema.decodeUnknownEffect(ServerNpmReleaseInput);
const decodeReleases = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({ tag_name: Schema.String, draft: Schema.optionalKey(Schema.Boolean) }),
    ),
  ),
);

/**
 * Answers the `npmRelease` RPC from this repository's GitHub releases. The npm `t3` package is the
 * upstream build, so it is never consulted; the names stay because clients already speak them.
 */
export class NpmRelease extends Context.Service<
  NpmRelease,
  {
    readonly get: (
      input: ServerNpmReleaseInput,
    ) => Effect.Effect<ServerNpmRelease | null, ServerNpmReleaseError>;
  }
>()("t3/cloud/npmRelease") {}

export const make = Effect.fn("NpmRelease.make")(function* () {
  const http = yield* HttpClient.HttpClient;
  const lookup = Effect.fn("NpmRelease.lookup")(function* (spec: string) {
    const unavailable = new ServerNpmReleaseError({ reason: "GitHub releases could not be read." });
    return yield* Effect.gen(function* () {
      for (let page = 1; page <= MAX_PAGES; page += 1) {
        const response = yield* http.get(cliReleaseIndexPageUrl(page), {
          headers: { Accept: "application/vnd.github+json" },
        });
        if (response.status < 200 || response.status >= 300) return yield* unavailable;
        const releases = yield* decodeReleases(yield* response.text);
        if (releases.length === 0) return null;
        const version =
          spec === "latest" || spec === "nightly"
            ? newestCliReleaseVersion(releases, spec === "latest" ? "stable" : "nightly")
            : releases.some((release) => release.draft !== true && release.tag_name === `v${spec}`)
              ? spec
              : undefined;
        if (version !== undefined) return { version };
      }
      return null;
    }).pipe(
      Effect.timeout(Duration.seconds(15)),
      Effect.mapError(() => unavailable),
    );
  });
  const cache = yield* Cache.makeWith(lookup, {
    capacity: 32,
    timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.minutes(1) : Duration.zero),
  });
  return NpmRelease.of({
    get: Effect.fn("NpmRelease.get")(function* (input) {
      const { spec } = yield* decodeInput(input).pipe(
        Effect.mapError(
          // oxlint-disable-next-line t3code/require-error-cause -- RPC wire error with no cause field; the reason already names the invalid input
          () => new ServerNpmReleaseError({ reason: "Invalid release version or track." }),
        ),
      );
      return yield* Cache.get(cache, spec);
    }),
  });
});

export const layer = Layer.effect(NpmRelease, make());
