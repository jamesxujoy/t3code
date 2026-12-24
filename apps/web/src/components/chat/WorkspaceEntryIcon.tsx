import { useAtomValue } from "@effect/atom-react";
import { botAtPathAtom } from "~/state/bots";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { T, useMessages } from "gt-react";

import { useFileMetadata } from "../../hooks/useFileMetadata";
import { TooltipPath } from "../ui/tooltip";
import { PierreEntryIcon } from "./PierreEntryIcon";

export function WorkspaceEntryIcon(props: {
  path: string;
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
  theme: "light" | "dark";
}) {
  const metadata = useFileMetadata(props.environmentId, props.path, props.cwd);
  return (
    <PierreEntryIcon
      pathValue={props.path}
      kind={metadata?.kind === "directory" ? "directory" : "file"}
      mimeType={metadata?.mimeType}
      theme={props.theme}
    />
  );
}

export function WorkspaceEntryTooltip(props: {
  path: string;
  label?: string;
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
}) {
  const metadata = useFileMetadata(props.environmentId, props.path, props.cwd);
  const messages = useMessages();
  const locale = useFormattingLocale();
  const bot = useAtomValue(botAtPathAtom(`${props.environmentId ?? ""}\u0000${props.path}`));
  // The folder a bot lives in says nothing about it.
  if (bot) return <T>Bot</T>;
  return (
    <>
      <TooltipPath>{props.label ?? props.path}</TooltipPath>
      {metadata?.byteLength === undefined
        ? null
        : ` · ${formatAttachmentSize(metadata.byteLength, messages, locale)}`}
    </>
  );
}
