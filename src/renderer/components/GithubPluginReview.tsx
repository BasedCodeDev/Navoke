import { useEffect, useRef } from "react";
import { pluginWarning, type GithubPluginPreview } from "../../cli/githubPlugin";
import { toneClassNames } from "@/lib/themes";
import { Button } from "./ui/button";

export function GithubPluginReview({
  preview,
  pending,
  onCancel,
  onApprove
}: {
  preview: GithubPluginPreview;
  pending: boolean;
  onCancel(): void;
  onApprove(token: string): void;
}): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const { manifest, existing } = preview;
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="m-auto w-full max-w-lg space-y-4 rounded-lg border border-border bg-background p-5 text-sm text-foreground shadow-xl backdrop:bg-slate-950/55"
      aria-labelledby="github-review-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <h3 id="github-review-title" className="text-base font-semibold">Review GitHub plugin</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [overflow-wrap:anywhere]">
        <dt>Plugin</dt><dd><bdi>{manifest.name}</bdi> {manifest.version} ({manifest.id})</dd>
        <dt>Repository</dt><dd>{preview.url}</dd>
        <dt>Commit</dt><dd className="font-mono text-xs">{preview.commit}</dd>
        <dt>Capabilities</dt><dd>{manifest.capabilities.join(", ") || "None declared"}</dd>
        {existing ? (
          <>
            <dt>Replaces</dt><dd>{existing.url ?? "Local or bundled plugin"} {existing.version}</dd>
          </>
        ) : null}
      </dl>
      <p className={`rounded-md border p-3 ${toneClassNames.warning}`}>
        {pluginWarning}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>Cancel</Button>
        <Button type="button" disabled={pending} onClick={() => onApprove(preview.token)}>
          {pending ? "Installing…" : existing ? "Replace plugin" : "Install plugin"}
        </Button>
      </div>
    </dialog>
  );
}
