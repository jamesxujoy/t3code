import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { botAtPathAtom } from "~/state/bots";
import { ContextChipLabel } from "../ContextChip";
import { ProjectFavicon } from "../ProjectFavicon";
import { WorkspaceEntryIcon } from "./WorkspaceEntryIcon";

export function FileTagChipContent(props: {
  icon?: ReactNode;
  path: string;
  label: string;
  theme: "light" | "dark";
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
}) {
  // A mentioned bot is a link to its folder, whose name means nothing to the reader.
  const bot = useAtomValue(botAtPathAtom(`${props.environmentId ?? ""}\u0000${props.path}`));
  if (bot) {
    return (
      <>
        <ProjectFavicon project={bot} className="size-[1em]" />
        <ContextChipLabel>{bot.title}</ContextChipLabel>
      </>
    );
  }
  return (
    <>
      {props.icon ?? (
        <WorkspaceEntryIcon
          path={props.path}
          environmentId={props.environmentId}
          cwd={props.cwd}
          theme={props.theme}
        />
      )}
      <ContextChipLabel>{props.label}</ContextChipLabel>
    </>
  );
}
