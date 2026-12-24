import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { shareLinkOrigin } from "@t3tools/shared/threadLinks";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";

import { appAtomRegistry } from "./registry.ts";
import { environmentSession } from "./server.ts";

const APP_URL = "t3code://app";

/** Where links copied on this device point: the environment's own server, else the installed app. */
const copiedLinkOriginAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const connection = get(environmentSession.preparedConnectionValueAtom(environmentId));
    return shareLinkOrigin([Option.getOrNull(connection)?.httpBaseUrl], APP_URL);
  }),
);
const APP_URL_ATOM = Atom.make(APP_URL);

export const copiedLinkOrigin = (environmentId: EnvironmentId): string =>
  appAtomRegistry.get(copiedLinkOriginAtom(environmentId));

export const useCopiedLinkOrigin = (environmentId: EnvironmentId | null): string =>
  useAtomValue(environmentId === null ? APP_URL_ATOM : copiedLinkOriginAtom(environmentId));
