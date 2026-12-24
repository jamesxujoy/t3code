import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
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
import { Textarea } from "../ui/textarea";
import { Toggle, ToggleGroup } from "../ui/toggle-group";

type BotFile = "SOUL.md" | "MEMORY.md";

export function BotFilesDialog({
  bot,
  onClose,
}: {
  readonly bot: EnvironmentProject;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [file, setFile] = useState<BotFile>("SOUL.md");
  // `shown` is the text the edit began from: saving must not replace what the bot wrote since.
  const [drafts, setDrafts] = useState<
    Partial<Record<BotFile, { readonly shown: string; readonly text: string }>>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const writeFile = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const query = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId: bot.environmentId,
      input: { cwd: bot.workspaceRoot, relativePath: file, allowMissing: true },
    }),
  );
  const draft = drafts[file];
  const text = draft?.text ?? query.data?.contents;
  const readOnly = query.data?.truncated === true || query.data?.readOnly === true;
  const changed = Object.entries(drafts).filter(([, entry]) => entry.text !== entry.shown);

  const save = async () => {
    setSaving(true);
    setError(null);
    for (const [relativePath, entry] of changed) {
      const result = await writeFile({
        environmentId: bot.environmentId,
        input: {
          cwd: bot.workspaceRoot,
          relativePath,
          contents: entry.text,
          ifRevisions: [fileContentRevision(entry.shown)],
        },
      });
      if (result._tag === "Failure") {
        setSaving(false);
        if (!isAtomCommandInterrupted(result)) {
          setError(
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
          );
        }
        return;
      }
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => (open || saving ? undefined : onClose())}>
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{bot.title}</DialogTitle>
          <DialogDescription>
            <T>The bot reads both at the start of every thread, and updates its memory itself.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <ToggleGroup
            aria-label={gt`Role or memory`}
            className="w-full *:flex-1"
            value={[file]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "SOUL.md" || value === "MEMORY.md") setFile(value);
            }}
          >
            <Toggle value="SOUL.md">
              <T context="who a bot is and what it does">Role</T>
            </Toggle>
            <Toggle value="MEMORY.md">
              <T context="what a bot remembers">Memory</T>
            </Toggle>
          </ToggleGroup>
          <Textarea
            key={file}
            rows={16}
            aria-label={file}
            disabled={text === undefined || readOnly || saving}
            value={text ?? ""}
            onChange={(event) =>
              setDrafts((current) => ({
                ...current,
                [file]: {
                  shown: current[file]?.shown ?? query.data?.contents ?? "",
                  text: event.target.value,
                },
              }))
            }
          />
          {(error ?? query.error) ? (
            <p role="alert" className="text-sm text-destructive">
              {error ?? query.error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button disabled={changed.length === 0 || saving} onClick={() => void save()}>
            <T>Save</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
