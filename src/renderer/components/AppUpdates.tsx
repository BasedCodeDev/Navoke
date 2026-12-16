import { ArrowDownToLine, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { UpdateState } from "../../main/updates/updater";
import { Button } from "./ui/button";

export function useAppUpdates(configReady: boolean) {
  const [state, setState] = useState<UpdateState>();
  const [open, setOpen] = useState(false);
  const updates = window.navoke.updates;
  useEffect(() => {
    let current = true;
    function receive(next: UpdateState) {
      setState(next);
      if (["available", "ready", "waiting", "rollback"].includes(next.phase)) setOpen(true);
    }
    const unsubscribe = updates.subscribe(receive);
    void updates.status().then(next => { if (current) receive(next); });
    return () => { current = false; unsubscribe(); };
  }, [updates]);
  useEffect(() => {
    if (configReady) void window.navoke.ready();
  }, [configReady]);

  if (!state) return {};
  const { phase, current, version, notes, percent, message } = state;
  const label = {
    idle: "", checking: "Checking for updates…", current: `Navoke ${current} is up to date.`,
    available: `Navoke ${version} is available`, downloading: `Downloading Navoke ${version} · ${percent}%`,
    ready: `Navoke ${version} verified`, staging: `Preparing Navoke ${version}…`,
    waiting: "Navoke will restart when queued and active work finishes.", restarting: "Restarting Navoke…",
    error: message, rollback: message
  }[phase];
  const check = () => { setOpen(true); void updates.check(); };
  const canCheck = ["idle", "current", "error", "rollback"].includes(phase);
  const title = canCheck ? "Check for updates" : "Show Navoke update";
  return {
    button: (
      <Button size="icon" variant="outline" aria-label={canCheck ? "Check for updates to Navoke" : title} title={title} className="relative"
        onClick={canCheck ? check : () => setOpen(true)}>
        <ArrowDownToLine size={16} />
        {version && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-primary" />}
      </Button>
    ),
    banner: open && phase !== "idle" && (
      <section aria-label="Navoke update" className="shrink-0 border-b border-border bg-card px-5 py-2 text-sm">
        <div className="mx-auto flex max-w-[1460px] items-center gap-3">
          <span role="status" className="min-w-0 break-words font-medium">{label}</span>
          {phase === "downloading" && <progress aria-label="Update download" max={100} value={percent} />}
          <div className="ml-auto flex items-center gap-2">
            {phase === "available" && <Button size="sm" onClick={() => void updates.download()}>Download update</Button>}
            {phase === "ready" && <Button size="sm" onClick={() => void updates.install()}>Install and restart</Button>}
            {canCheck && <Button size="sm" variant="outline" onClick={check}>Check again</Button>}
            <Button size="sm" variant="ghost" aria-label="Hide update" onClick={() => setOpen(false)}><X size={15} /></Button>
          </div>
        </div>
        {notes && <details className="mx-auto max-w-[1460px] text-xs text-muted-foreground">
          <summary className="w-fit cursor-pointer">Release notes</summary>
          <div className="mt-2 max-h-40 select-text overflow-auto whitespace-pre-wrap break-words">{notes}</div>
        </details>}
      </section>
    )
  };
}
