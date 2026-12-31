import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { isBotProject } from "@t3tools/client-runtime/state/bots";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { Space } from "@t3tools/contracts/space";
import { T, useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { useProjects } from "../../state/entities";
import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";

export interface SpaceHost {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly botsRoot: string | undefined;
  readonly spacesRoot: string;
}

/** Creates a space, or changes the goal and projects of `space`. */
export function SpaceDialog({
  hosts,
  defaultEnvironmentId,
  space,
  onClose,
  onSaved,
}: {
  readonly hosts: ReadonlyArray<SpaceHost>;
  readonly defaultEnvironmentId: EnvironmentId | null;
  readonly space: Space | null;
  readonly onClose: () => void;
  readonly onSaved: (environmentId: EnvironmentId, projectId: ProjectId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const projects = useProjects();
  const createSpace = useAtomCommand(projectEnvironment.createSpace, { reportFailure: false });
  const updateSpace = useAtomCommand(projectEnvironment.updateSpace, { reportFailure: false });
  const [environmentId, setEnvironmentId] = useState(defaultEnvironmentId);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState(space?.goal ?? "");
  const [projectIds, setProjectIds] = useState<ReadonlyArray<ProjectId>>(space?.projectIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const host = hosts.find((candidate) => candidate.environmentId === environmentId);
  const codeProjects = projects
    .filter(
      (project) =>
        project.environmentId === environmentId &&
        !isBotProject(project, host?.botsRoot) &&
        !isBotProject(project, host?.spacesRoot),
    )
    .toSorted((left, right) => left.title.localeCompare(right.title));
  const canSave = environmentId !== null && (space !== null || name.trim() !== "") && !saving;

  const submit = async () => {
    if (environmentId === null || !canSave) return;
    setSaving(true);
    setError(null);
    const fields = { goal: goal.trim(), projectIds };
    const result =
      space === null
        ? await createSpace({ environmentId, input: { ...fields, name: name.trim() } })
        : await updateSpace({ environmentId, input: { ...fields, projectId: space.projectId } });
    setSaving(false);
    if (result._tag === "Success") {
      return onSaved(environmentId, space?.projectId ?? result.value!.projectId);
    }
    if (!isAtomCommandInterrupted(result)) {
      setError(thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open || saving ? undefined : onClose())}>
      <DialogPopup className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {space === null ? <T>New space</T> : <T>Goal and projects</T>}
            </DialogTitle>
            <DialogDescription>
              <T>The main chat reads these before it hands out work.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {space === null ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-name`}>
                  <T context="a space's name">Name</T>
                </Label>
                <Input
                  id={`${id}-name`}
                  autoFocus
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-goal`}>
                <T context="what a space is for">Goal</T>
              </Label>
              <Textarea
                id={`${id}-goal`}
                rows={4}
                maxLength={8000}
                placeholder={gt`Ship version 2: the new editor, its docs, and the migration.`}
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
              />
            </div>
            {space === null && hosts.length > 1 ? (
              <div className="flex flex-col gap-2">
                <Label>
                  <T>Lives on</T>
                </Label>
                <Select
                  value={environmentId}
                  onValueChange={(value) => {
                    if (value === null) return;
                    setEnvironmentId(value);
                    setProjectIds([]);
                  }}
                >
                  <SelectTrigger aria-label={gt`Lives on`}>
                    <SelectValue>{host?.label}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {hosts.map((candidate) => (
                      <SelectItem key={candidate.environmentId} value={candidate.environmentId}>
                        {candidate.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}
            {codeProjects.length > 0 ? (
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-2 text-sm font-medium">
                  <T>Projects it works in</T>
                </legend>
                {codeProjects.map((project) => (
                  <label key={project.id} className="flex items-center gap-2 py-1 text-sm">
                    <Checkbox
                      checked={projectIds.includes(project.id)}
                      onCheckedChange={(checked) =>
                        setProjectIds((current) =>
                          checked
                            ? [...current, project.id]
                            : current.filter((candidate) => candidate !== project.id),
                        )
                      }
                    />
                    <ProjectFavicon project={project} className="size-4" />
                    <span dir="auto" className="min-w-0 truncate">
                      {project.title}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!canSave}>
              {space === null ? <T>Create space</T> : <T>Save</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
