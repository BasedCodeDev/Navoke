import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, Plus, RefreshCw, X } from "lucide-react";
import type { BrowserCommand, BrowserState } from "../../shared/browser";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { pauseRun, resumeRun } from "../lib/api";
import { cn } from "@/lib/utils";

export function BrowserPanel({ covered }: { covered: boolean }) {
  const [state, setState] = useState<BrowserState>();
  const owned = Boolean(state?.tabs.find(tab => tab.id === state.active)?.owner);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const address = useRef<HTMLInputElement>(null);

  function send(command: BrowserCommand) {
    setError("");
    void window.navoke.browserCommand(command).catch((reason: Error) =>
      setError(reason.message.replace(/^.*Error: /, "")));
  }

  useEffect(() => {
    const unsubscribe = window.navoke.onBrowserState(setState);
    send({ type: "state" });
    return unsubscribe;
  }, []);

  useLayoutEffect(() => {
    setDraft(null);
    if (state && !state.url) address.current?.focus();
  }, [state?.active, state?.url, state?.clearing]);

  // Native child views sit above the entire DOM, including dialogs.
  const visible = !covered && !confirm && Boolean(state?.url);
  const message = error || state?.message;
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !visible) return;
    function resize() {
      const { x, y, width, height } = element!.getBoundingClientRect();
      void window.navoke.browserCommand({ type: "layout", bounds: { x, y, width, height } });
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => {
      observer.disconnect();
      void window.navoke.browserCommand({ type: "layout", bounds: null });
    };
  }, [visible, message, state?.runId]);

  function navigate(value: string) {
    setDraft(null);
    send({ type: "navigate", address: value });
  }

  return (
    <section aria-label="Integrated browser" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-2 py-1">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {state?.tabs.map(tab => (
            <div key={tab.id} className={cn("flex w-44 shrink-0 items-center rounded-md px-2 text-xs",
              tab.id === state.active ? "bg-background shadow-sm" : "text-muted-foreground hover:bg-muted")}>
              <button className="flex-1 truncate py-2 text-left" aria-pressed={tab.id === state.active}
                onClick={() => send({ type: "activate", id: tab.id })}>{tab.owner && <strong>{tab.owner} · </strong>}{tab.title}</button>
              <button disabled={!!tab.owner} aria-label={"Close " + tab.title} className="rounded p-1 hover:bg-muted disabled:hidden"
                onClick={() => send({ type: "close", id: tab.id })}><X size={14} /></button>
            </div>
          ))}
        </div>
        <Button variant="ghost" size="sm" aria-label="New tab" disabled={state?.clearing} onClick={() => send({ type: "new" })}><Plus size={16} /></Button>
        <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">Shared session · Preview</span>
        <Button variant="outline" size="sm" disabled={state?.clearing} onClick={() => setConfirm(true)}>Clear session</Button>
      </div>
      {state?.runId && (
        <div className="flex items-center justify-between gap-2 border-b px-3 py-1 text-sm">
          <div className="max-h-36 min-w-0 select-text overflow-auto whitespace-pre-wrap break-words">
            <span>{state.runStatus === "waiting_manual" ? state.manualMessage ?? "Complete the requested step here, then resume." :
            state.runStatus === "pausing" ? "Waiting for a safe pause…" : "Workflow running · View only"}</span>
            {state.materials?.files.map((file, index) => (
              <div className="text-xs text-muted-foreground" key={index}>Attach {file}</div>
            ))}
            {state.materials?.text && <div>{state.materials.text}</div>}
          </div>
          {state.materials?.text && (
            <Button type="button" variant="outline" size="sm"
              onClick={() => void navigator.clipboard.writeText(state.materials!.text).catch(reason => setError(String(reason)))}>
              Copy text
            </Button>
          )}
          <Button type="button" size="sm" disabled={state.runStatus === "pausing"}
            onClick={() => void (state.runStatus === "waiting_manual" ? resumeRun : pauseRun)(state.runId!)
              .catch(reason => setError(String(reason)))}>
            {state.runStatus === "waiting_manual" ? "Resume workflow" : "Pause and interact"}
          </Button>
        </div>
      )}
      <form className="flex items-center gap-1 border-b border-border p-2" onSubmit={event => {
        event.preventDefault();
        navigate(address.current!.value);
      }}>
        <Button type="button" size="sm" variant="ghost" aria-label="Back" disabled={owned || !state?.back} onClick={() => send({ type: "back" })}><ArrowLeft size={16} /></Button>
        <Button type="button" size="sm" variant="ghost" aria-label="Forward" disabled={owned || !state?.forward} onClick={() => send({ type: "forward" })}><ArrowRight size={16} /></Button>
        <Button type="button" size="sm" variant="ghost" aria-label={state?.loading ? "Stop" : "Reload"} disabled={owned || !state?.url}
          onClick={() => send({ type: state?.loading ? "stop" : "reload" })}>{state?.loading ? <X size={16} /> : <RefreshCw size={15} />}</Button>
        <Input disabled={owned || !state || state.clearing} ref={address} aria-label="Website address" autoComplete="off" spellCheck={false} className="mx-1 h-8"
          placeholder="Enter a website address" value={draft ?? state?.url ?? ""}
          onBlur={event => { if (!event.relatedTarget) setDraft(null); }} onFocus={event => event.target.select()} onChange={event => setDraft(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape") setDraft(null); }}/>
        <Button size="sm" disabled={owned || state?.clearing}>Go</Button>
      </form>
      {message && <p role="alert" className="px-4 py-2 text-sm text-destructive">{message}</p>}
      <div ref={viewport} className="grid min-h-0 flex-1 place-items-center overflow-auto">
        {confirm ? (
          <div className="space-y-4 text-center">
            <h2 className="font-semibold">Clear this browser session?</h2>
            <p className="text-sm text-muted-foreground">This closes every preview tab and removes saved site data across all projects.</p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button>
              <Button variant="destructive" onClick={() => { setConfirm(false); send({ type: "clear" }); }}>Close tabs and clear</Button>
            </div>
          </div>
        ) : !state?.url && (
          <div className="max-w-md space-y-3 px-5 text-center">
            <Globe className="mx-auto text-primary" size={32} />
            <h2 className="text-lg font-semibold">{state?.clearing ? "Clearing session…" : "Open a service"}</h2>
            <p className="text-sm text-muted-foreground">Sign in directly on a trusted HTTPS site. Tabs share saved sign-ins on this device across projects. Select “Use the integrated browser” in compatible workflows.</p>
            <Button size="sm" variant="outline" onClick={() => address.current?.focus()}>Enter website address</Button>
          </div>
        )}
      </div>
    </section>
  );
}
