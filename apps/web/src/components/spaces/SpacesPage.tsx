import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { isBotProject } from "@t3tools/client-runtime/state/bots";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { groupSpaceThreads, type SpaceThreadGroup } from "@t3tools/client-runtime/state/spaces";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Space } from "@t3tools/contracts/space";
import { Link, useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import { LayersIcon, PencilIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { useClientSettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useProjects, useVisibleThreadShells, waitForThreadShell } from "../../state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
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
import { SpaceDialog, type SpaceHost } from "./SpaceDialog";

const GROUPS: Record<SpaceThreadGroup, { readonly label: string; readonly dot: string }> = {
  needsYou: { label: msg("Needs you"), dot: "bg-amber-500" },
  working: { label: msg("In progress"), dot: "bg-blue-500" },
  idle: { label: msg("Finished its turn"), dot: "bg-muted-foreground/40" },
};

function SpaceCard({
  project,
  connected,
  hostLabel,
  opening,
  onOpen,
  onEdit,
}: {
  readonly project: EnvironmentProject;
  readonly connected: boolean;
  readonly hostLabel: string | null;
  readonly opening: boolean;
  readonly onOpen: () => void;
  readonly onEdit: (space: Space) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const grouping = useClientSettings(selectProjectGroupingSettings);
  const { environmentId } = project;
  const spaces = useEnvironmentQuery(
    connected ? projectEnvironment.spaces({ environmentId, input: {} }) : null,
    m,
  );
  const space = spaces.data?.spaces.find((candidate) => candidate.projectId === project.id);
  const threads = useVisibleThreadShells().filter(
    (thread) => thread.environmentId === environmentId,
  );
  const groups = space ? groupSpaceThreads(space, threads) : [];

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3 sm:p-4">
      <div className="flex items-start gap-1">
        <button
          type="button"
          disabled={!connected || opening}
          onClick={onOpen}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-md p-1 text-left hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60"
        >
          <ProjectFavicon project={project} className="mt-0.5 size-5" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span dir="auto" className="truncate text-sm font-medium">
              {project.title}
            </span>
            {space?.goal ? (
              <span dir="auto" className="line-clamp-2 text-sm text-muted-foreground">
                {space.goal}
              </span>
            ) : null}
          </span>
          {hostLabel ? (
            <span className="truncate text-xs text-muted-foreground">{hostLabel}</span>
          ) : null}
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={space === undefined}
          aria-label={gt`Goal and projects of ${{ name: project.title }}`}
          onClick={() => space && onEdit(space)}
        >
          <PencilIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Settings for ${{ name: project.title }}`}
          onClick={() =>
            void navigate({
              to: "/projects/$projectKey",
              params: { projectKey: deriveLogicalProjectKeyFromSettings(project, grouping) },
            })
          }
        >
          <SettingsIcon />
        </Button>
      </div>
      {spaces.error ? (
        <p role="alert" className="px-1 text-sm text-destructive">
          {spaces.error}
        </p>
      ) : null}
      {groups.map(({ group, threads: inGroup }) => (
        <section key={group} className="flex flex-col gap-0.5 px-1">
          <h2 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span aria-hidden className={cn("size-1.5 rounded-full", GROUPS[group].dot)} />
            {m(GROUPS[group].label)}
          </h2>
          <ul>
            {inGroup.map((thread) => (
              <li key={thread.id}>
                <Link
                  to="/$environmentId/$threadId"
                  params={{ environmentId, threadId: thread.id }}
                  dir="auto"
                  className="block truncate rounded-md px-3.5 py-1 text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {thread.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {space && groups.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground">
          <T>No threads yet. Open the main chat and say what you want done.</T>
        </p>
      ) : null}
    </li>
  );
}

export function SpacesPage() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const projects = useProjects();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const openHome = useAtomCommand(projectEnvironment.openSpaceHome, { reportFailure: false });
  const [dialog, setDialog] = useState<{
    readonly environmentId: EnvironmentId | null;
    readonly space: Space | null;
  } | null>(null);
  const [opening, setOpening] = useState<ProjectId | null>(null);

  const environmentById = new Map(
    environments.map((environment) => [environment.environmentId, environment] as const),
  );
  const hosts = environments.flatMap((environment): SpaceHost[] => {
    const spacesRoot = environment.serverConfig?.spacesRoot;
    return environment.connection.phase === "connected" && spacesRoot !== undefined
      ? [
          {
            environmentId: environment.environmentId,
            label: environment.label,
            botsRoot: environment.serverConfig?.botsRoot,
            spacesRoot,
          },
        ]
      : [];
  });
  const homes = projects
    .filter((project) =>
      isBotProject(project, environmentById.get(project.environmentId)?.serverConfig?.spacesRoot),
    )
    .toSorted((left, right) => left.title.localeCompare(right.title));

  const openSpace = async (environmentId: EnvironmentId, projectId: ProjectId) => {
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
          title: gt`Could not open the space`,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
    setOpening(null);
  };

  const newSpaceButton = (
    <Button
      size="sm"
      disabled={hosts.length === 0}
      onClick={() =>
        setDialog({
          environmentId:
            hosts.find((host) => host.environmentId === primaryEnvironmentId)?.environmentId ??
            hosts[0]?.environmentId ??
            null,
          space: null,
        })
      }
    >
      <PlusIcon />
      <T>New space</T>
    </Button>
  );

  return (
    <SidebarInset
      {...workspaceAreaProps("spaces", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Spaces breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current>
              <h1 className="min-w-0">
                <WorkspaceBreadcrumbText>
                  <T>Spaces</T>
                </WorkspaceBreadcrumbText>
              </h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
          {homes.length > 0 ? newSpaceButton : null}
        </WorkspacePageHeader>
        {homes.length === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <LayersIcon />
                </EmptyMedia>
                <EmptyTitle>
                  <T>No spaces yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>
                    A space has one main chat for a goal. It hands work to threads in your projects
                    and tells you when they finish or need an answer.
                  </T>
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{newSpaceButton}</EmptyContent>
            </Empty>
          </div>
        ) : (
          <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-auto">
            <ul className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 sm:p-6">
              {homes.map((project) => {
                const environment = environmentById.get(project.environmentId);
                return (
                  <SpaceCard
                    key={`${project.environmentId}:${project.id}`}
                    project={project}
                    connected={environment?.connection.phase === "connected"}
                    hostLabel={environments.length > 1 ? (environment?.label ?? null) : null}
                    opening={opening !== null}
                    onOpen={() => void openSpace(project.environmentId, project.id)}
                    onEdit={(space) => setDialog({ environmentId: project.environmentId, space })}
                  />
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {dialog ? (
        <SpaceDialog
          hosts={hosts}
          defaultEnvironmentId={dialog.environmentId}
          space={dialog.space}
          onClose={() => setDialog(null)}
          onSaved={(environmentId, projectId) => {
            setDialog(null);
            if (dialog.space === null) void openSpace(environmentId, projectId);
          }}
        />
      ) : null}
    </SidebarInset>
  );
}
