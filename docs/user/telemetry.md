# Product usage data and diagnostics

This build sends no telemetry: no usage events, error reports, connection traces or mobile crash reports. There is no setting to turn it on, and `T3CODE_TELEMETRY_TIER` and `T3CODE_TELEMETRY_ENABLED` have no effect. If you connect an official T3 Code app to this server, its settings show this server's telemetry as locked at Off. An official app or server still follows its own telemetry setting.

Traffic that features need still happens, such as provider requests, model list and update checks, and T3 Connect if you use it. The agents you run (Claude Code, Codex and others) have their own telemetry settings.

## Agent feedback

Agent feedback reports stay on this computer and are never delivered to the T3 team. See them with `t3 feedback list [--json]`, or turn the feature off in **Settings → Maintenance → Agent feedback**.

## Agent activity for mobile notifications

**Settings → Sharing & access → Publish agent activity** sends project and thread titles, model names, and turn status to the T3 Connect relay for [mobile notifications and live activities](./mobile-notifications.md). This is not telemetry. Turn it off on the host if you don't want it.

## Export diagnostics to your own OpenTelemetry receiver

This sends traces, metrics, and logs to a receiver that you run. It is off until you set an endpoint.

Open **Settings → Maintenance → Diagnostics** (per environment), enter OTLP HTTP endpoints (for example `http://localhost:4318/v1/traces`), save, and restart the server. Use **Test** to check the connection.

`T3CODE_OTLP_*_URL` and the standard `OTEL_EXPORTER_OTLP_*` variables override saved settings. For auth and protobuf, use `T3CODE_OTLP_HEADERS` / `T3CODE_OTLP_PROTOCOL=http/protobuf` or the standard `OTEL_EXPORTER_OTLP_*` equivalents.

Saved endpoints are sent without headers. For a receiver that needs auth headers, set its endpoint with `T3CODE_OTLP_*_URL` plus `T3CODE_OTLP_HEADERS`, or with `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_<SIGNAL>_ENDPOINT` plus the matching `OTEL_EXPORTER_OTLP_[<SIGNAL>_]HEADERS`.
