import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import { AnalyticsService } from "../src/telemetry/AnalyticsService.ts";

/** Record events in tests that the real service drops. */
export const makeTestAnalytics = (
  record: AnalyticsService["Service"]["record"] = () => Effect.succeed(false),
) =>
  AnalyticsService.of({
    status: Effect.succeed({ effectiveTier: "minimal", configuredTier: "minimal" }),
    statusChanges: Stream.empty,
    setTier: () => Effect.die("Unexpected telemetry change"),
    record,
    recordError: () => Effect.succeed(false),
  });

export const layerTestAnalytics = Layer.succeed(AnalyticsService, makeTestAnalytics());
