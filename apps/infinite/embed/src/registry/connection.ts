/**
 * The loader owns the transitions (`loader.ts`): `connecting` while the device challenge is solved and
 * the device registered in the background, and again while the workspace is opened on the first click;
 * `ready` once the workspace brain is attached; `failed` with one sentence when either did not happen;
 * `idle` when nothing is in flight (an unlinked site, or registered with the panel still closed).
 *
 * THE PANEL'S HALF (`panel/panel.ts`, drawn by whoever owns the panel): `PanelHandle.connection?(c)` is
 * called once with this object. The panel subscribes; while `connecting` it shows a subtle progress line
 * reading `connectingLine()` and holds a send until `whenReady()` settles, then sends; on `failed` it
 * shows `sentence()` with a Retry button that calls `retry()`. A panel without that method still gets
 * the failure, as a note in the transcript (`loader.ts`), so it is never silent.
 */
import { t } from "../../../src/i18n/i18n.js";

export type ConnectionState = "idle" | "connecting" | "ready" | "failed";

export interface Connection {
  state(): ConnectionState;
  /** The one sentence for `failed`, or null. */
  sentence(): string | null;
  /** True once the workspace can answer; false on a failure or when nothing is in flight. */
  whenReady(): Promise<boolean>;
  /** The Retry button. */
  retry(): void;
  /** Told the state now and on every change; answers the unsubscribe. */
  subscribe(fn: (state: ConnectionState) => void): () => void;
}

/** The line a panel shows while connecting, in the visitor's language. */
export const connectingLine = (): string => t("Connecting securely…");

export interface ConnectionControl extends Connection {
  set(state: ConnectionState, sentence?: string | null): void;
}

export function createConnection(onRetry: () => void): ConnectionControl {
  let now: ConnectionState = "idle";
  let said: string | null = null;
  const watchers = new Set<(s: ConnectionState) => void>();
  let waiting: Array<(ok: boolean) => void> = [];
  return {
    state: () => now,
    sentence: () => said,
    whenReady: () => (now === "connecting" ? new Promise<boolean>((r) => waiting.push(r)) : Promise.resolve(now === "ready")),
    retry: onRetry,
    subscribe(fn) {
      watchers.add(fn);
      fn(now);
      return () => void watchers.delete(fn);
    },
    set(state, sentence = null) {
      now = state;
      said = state === "failed" ? sentence : null;
      if (state !== "connecting") {
        const done = waiting;
        waiting = [];
        for (const r of done) r(state === "ready");
      }
      for (const fn of watchers) fn(state);
    },
  };
}
