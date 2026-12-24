import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { projectEnvironment } from "../../state/projects";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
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

export function NewBotDialog({
  hosts,
  defaultEnvironmentId,
  onClose,
  onCreated,
}: {
  readonly hosts: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly label: string;
  }>;
  readonly defaultEnvironmentId: EnvironmentId | null;
  readonly onClose: () => void;
  readonly onCreated: (environmentId: EnvironmentId, projectId: ProjectId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const createBot = useAtomCommand(projectEnvironment.createBot, { reportFailure: false });
  const [environmentId, setEnvironmentId] = useState(defaultEnvironmentId);
  const [name, setName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (environmentId === null || !name.trim() || saving) return;
    setSaving(true);
    setError(null);
    const result = await createBot({
      environmentId,
      input: { name: name.trim(), purpose: purpose.trim() },
    });
    setSaving(false);
    if (result._tag === "Success") return onCreated(environmentId, result.value.projectId);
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
              <T>New bot</T>
            </DialogTitle>
            <DialogDescription>
              <T>You can change its role later, or let the bot ask you in its first thread.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-name`}>
                <T context="a bot's name">Name</T>
              </Label>
              <Input
                id={`${id}-name`}
                autoFocus
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-purpose`}>
                <T>Who it is and what it does</T>
              </Label>
              <Textarea
                id={`${id}-purpose`}
                rows={5}
                maxLength={8000}
                placeholder={gt`Reviews my changes before I push. Direct, and explains why.`}
                value={purpose}
                onChange={(event) => setPurpose(event.target.value)}
              />
            </div>
            {hosts.length > 1 ? (
              <div className="flex flex-col gap-2">
                <Label>
                  <T>Lives on</T>
                </Label>
                <Select
                  value={environmentId}
                  onValueChange={(value) => {
                    if (value !== null) setEnvironmentId(value);
                  }}
                >
                  <SelectTrigger aria-label={gt`Lives on`}>
                    <SelectValue>
                      {hosts.find((host) => host.environmentId === environmentId)?.label}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {hosts.map((host) => (
                      <SelectItem key={host.environmentId} value={host.environmentId}>
                        {host.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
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
            <Button type="submit" disabled={environmentId === null || !name.trim() || saving}>
              <T>Create bot</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
