export type BrowserCommand =
  | { type: "state" | "new" | "back" | "forward" | "reload" | "stop" | "clear" }
  | { type: "navigate"; address: string }
  | { type: "activate" | "close"; id: number }
  | { type: "layout"; bounds: { x: number; y: number; width: number; height: number } | null };

export interface BrowserState {
  tabs: Array<{ id: number; owner?: string; title: string }>;
  active: number;
  runId?: string;
  runStatus?: string;
  manualMessage?: string;
  materials?: { text: string; files: string[] };
  url: string;
  loading: boolean;
  back: boolean;
  forward: boolean;
  message: string;
  clearing: boolean;
}
