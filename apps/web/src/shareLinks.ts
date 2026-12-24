import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { shareLinkOrigin } from "@t3tools/shared/threadLinks";

import { readPreparedConnection } from "./state/session";

/**
 * Where links copied out of this page point: the environment's own server, else the server this
 * page came from. The desktop app's page has a custom scheme, so its last resort opens the app.
 */
export function copiedLinkOrigin(environmentId: EnvironmentId | null | undefined): string {
  const configured = import.meta.env.VITE_HOSTED_APP_URL?.trim();
  if (configured) return configured;
  const { protocol, host, origin } = window.location;
  const page = /^https?:$/.test(protocol) ? origin : `${protocol}//${host || "app"}`;
  const server = environmentId ? readPreparedConnection(environmentId)?.httpBaseUrl : null;
  return shareLinkOrigin([server, page], page);
}
