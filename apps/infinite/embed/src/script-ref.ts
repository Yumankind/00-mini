/**
 * WHICH SCRIPT TAG IS OURS, AND WHAT ITS FILE NAME SAYS — shared by the chat loader (`loader.ts`) and
 * the monitoring loader (`monitor-entry.ts`), so the monitoring one does not import the chat one.
 */

/** `/e/ia_….js` — the ref is what the loader carries and what everything later is keyed on. */
export function refFromSrc(src: string): string | null {
  const m = /\/e\/([A-Za-z0-9_-]{4,80})\.js(?:[?#].*)?$/.exec(src);
  return m ? m[1]! : null;
}

export function ownScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && refFromSrc(current.src)) return current;
  // `async` scripts lose `currentScript` when they run from cache in some engines; find ourselves
  // by the shape of the URL instead. Both paths agree on the ref, which is the only thing needed.
  for (const s of document.querySelectorAll("script[src]")) {
    if (s instanceof HTMLScriptElement && refFromSrc(s.src)) return s;
  }
  return null;
}
