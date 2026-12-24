import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { isBotProject } from "@t3tools/client-runtime/state/bots";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { BotIcon, BrainIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useClientSettings } from "../../hooks/useSettings";
import { useProjects, waitForThreadShell } from "../../state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BotFilesDialog } from "./BotFilesDialog";
import { NewBotDialog } from "./NewBotDialog";

export function BotsPage() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const projects = useProjects();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openHome = useAtomCommand(projectEnvironment.openBotHome, { reportFailure: false });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<EnvironmentProject | null>(null);
  const [opening, setOpening] = useState<ProjectId | null>(null);

  const hosts = environments.filter(
    (environment) =>
      environment.connection.phase === "connected" && environment.serverConfig?.botsRoot != null,
  );
  const environmentById = new Map(
    environments.map((environment) => [environment.environmentId, environment] as const),
  );
  const bots = projects
    .filter((project) =>
      isBotProject(project, environmentById.get(project.environmentId)?.serverConfig?.botsRoot),
    )
    .toSorted((left, right) => left.title.localeCompare(right.title));

  const openBot = async (environmentId: EnvironmentId, projectId: ProjectId) => {
    setOpening(projectId);
    const result = await openHome({ environmentId, input: { projectId } });
    if (result._tag === "Success") {
      const { threadId } = result.value;
      // The route calls a thread missing until this client has heard of it.
      await waitForThreadShell({ environmentId, threadId });
      await navigate({ to: "/$environmentId/$threadId", params: { environmentId, threadId } });
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`Could not open the bot`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
    setOpening(null);
  };

  const newBotButton = (
    <Button size="sm" disabled={hosts.length === 0} onClick={() => setCreating(true)}>
      <PlusIcon />
      <T>New bot</T>
    </Button>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("bots", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Bots breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="min-w-0">
                <WorkspaceBreadcrumbText>
                  <T>Bots</T>
                </WorkspaceBreadcrumbText>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {bots.length > 0 ? newBotButton : null}
        </WorkspacePageHeader>
        {bots.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BotIcon />
                </EmptyMedia>
                <EmptyTitle>
                  <T>No bots yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>
                    A bot keeps its role and memory across threads, works on a schedule, and hands
                    code changes to threads in your projects.
                  </T>
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{newBotButton}</EmptyContent>
            </Empty>
          </div>
        ) : (
          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto">
            <ul className="mx-auto w-full max-w-3xl divide-y p-4 sm:p-6">
              {bots.map((bot) => {
                const environment = environmentById.get(bot.environmentId);
                const connected = environment?.connection.phase === "connected";
                return (
                  <li
                    key={`${bot.environmentId}:${bot.id}`}
                    className="flex items-center gap-2 py-2"
                  >
                    <button
                      type="button"
                      disabled={!connected || opening !== null}
                      onClick={() => void openBot(bot.environmentId, bot.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md p-2 text-left hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
                    >
                      <ProjectFavicon project={bot} className="size-5" />
                      <span dir="auto" className="min-w-0 flex-1 truncate text-sm font-medium">
                        {bot.title}
                      </span>
                      {environments.length > 1 && environment ? (
                        <span className="truncate text-xs text-muted-foreground">
                          {environment.label}
                        </span>
                      ) : null}
                    </button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!connected}
                      onClick={() => setEditing(bot)}
                    >
                      <BrainIcon />
                      <T>Role and memory</T>
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={gt`Settings for ${{ name: bot.title }}`}
                      onClick={() =>
                        void navigate({
                          to: "/projects/$projectKey",
                          params: {
                            projectKey: deriveLogicalProjectKeyFromSettings(bot, grouping),
                          },
                        })
                      }
                    >
                      <SettingsIcon />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {creating ? (
        <NewBotDialog
          hosts={hosts}
          defaultEnvironmentId={
            hosts.find((host) => host.environmentId === primaryEnvironmentId)?.environmentId ??
            hosts[0]?.environmentId ??
            null
          }
          onClose={() => setCreating(false)}
          onCreated={(environmentId, projectId) => {
            setCreating(false);
            void openBot(environmentId, projectId);
          }}
        />
      ) : null}
      {editing ? <BotFilesDialog bot={editing} onClose={() => setEditing(null)} /> : null}
    </SidebarInset>
  );
}
