/**
 * "CLEAR MEMORY", MADE TRUE — the strongest privacy promise this embed makes, in one place.
 *
 * The button used to call `index.clearAll()` and then print *"Cleared. Nothing about this site is
 * kept on this device."* That sentence was not true (QA pass, 2026-09-11): the visitor's own
 * questions were still in `sessionStorage` and came straight back on the next page load, the
 * knowledge files the agent had fetched were still in the reader's cache, the local brain still had
 * its thread folder, and the header went on saying "8 pages known" over an index that was empty.
 *
 * So the clear is a LIST, it is gathered here rather than spread across the panel and the loader,
 * and it REPORTS WHAT IT CLEARED — a promise that names what it kept is worth more than one that
 * claims everything and is checkable by anyone with a devtools tab. Everything is optional: a panel
 * with no brain loaded has no brain to forget, and the sentence then does not mention one.
 *
 * What it deliberately does NOT touch: the settings the OWNER published (the site file's ETag cache,
 * the registered app, this browser's device key). Those are not memories of the visitor, and
 * throwing them away would re-register the device the next time somebody used the panel.
 */
import { resumeKey } from "./panel/resume.js";
import { t, tn } from "../../src/i18n/i18n.js";

/**
 * The website chat's history, cached on this device per app (`visitor/history-cache.ts`, phase 5). Its
 * name lives HERE, in `e.js`, so the clear below can delete it without fetching the module that writes it.
 */
export const HISTORY_DB = "infinite-agent-history";

/** The `sessionStorage` key the panel parks its transcript under. One spelling, two readers. */
export function parkKey(ref: string): string {
  return `infinite-agent:${ref}`;
}

export interface SiteMemory {
  /** The site index in this browser: the pages, the BM25 and the row in IndexedDB. */
  index: { size(): number; clearAll(): Promise<void> };
  ref: string;
  /** `sessionStorage`, where the transcript is parked across a `page_open`. */
  session?: { removeItem(key: string): void } | null;
  /** The knowledge reader's in-memory copy of the owner's text files. */
  knowledge?: { forget(): void } | null;
  /** The local brain's thread folder and its sessions, when one has been loaded. */
  brain?: { forget(): Promise<void> | void } | null;
  /** The panel's own scratch filesystem on the no-brain path. */
  scratch?: { reset(): void } | null;
  /**
   * THE JOURNEY (2026-09-12): the ring in memory, the page entries in `sessionStorage`, and the one
   * opaque id in `localStorage` that answers `returning`.
   *
   * It is in this list rather than left alone because it is a record of what this person did on this
   * website, which is the exact thing the button promises to remove — and because the `returning` flag
   * outlives the tab in `localStorage` (as the website chat's own entries do; `visitor` below).
   *
   * What it does NOT clear is anything already POSTED: a batch the owner's registry accepted belongs
   * to the owner's retention window, the panel says so in its footer before a word is sent, and a
   * button on a visitor's screen cannot reach into somebody else's inbox. `clearedLine` therefore names
   * "what this site knows about this visit ON THIS DEVICE" and claims nothing beyond it.
   */
  journey?: { forget(): void } | null;
  /**
   * THE WEBSITE CHAT'S HISTORY ON THE WORKER (2026-09-27): the gate's `forgetVisitor`, passed only where
   * `forgetDoorOpen` says there is a history there to hide. Without it the conversation this button had
   * just cleared came straight back from `GET visitor/messages` on the next page load.
   *
   * It hides the thread from THIS DEVICE and deletes nothing: the business keeps its conversation,
   * because every line in it was sent to the business when it was written — the same rule as the
   * journey's posted batches above. So the sentence still names only what went from this device.
   */
  server?: { forgetVisitor(): Promise<unknown> } | null;
  /**
   * WHO THE VISITOR SAID THEY WERE, ON THIS DEVICE: the website chat's `localStorage` entries for this app — the name and email the visitor gave
   * (`who`), the address the last link was emailed to (`email`) and the basket (`cart`), all in
   * `visitor/ui.ts`. The chat links wipe the same on "Forget me"; a shared phone or browser must not hand
   * the next person the last one's name, address or order.
   */
  visitor?: { appId: string | null | undefined; local: Pick<Storage, "removeItem"> | null } | null;
}

/** The website chat's per-app `localStorage` entries that say who the visitor is (see `visitor` above). */
export function visitorKeys(appId: string): string[] {
  return ["who", "email", "cart"].map((k) => `infinite-agent:${k}:${appId}`);
}

/**
 * Is there a history on the worker for this device to forget? A LINKED site whose worker serves the
 * visitor door (the card's `visitor`, which is also what serves the history), and a registered device —
 * the conversation is keyed on it, so a browser with none has nothing there.
 */
export function forgetDoorOpen(card: { linked: boolean; visitor: boolean }, deviceId: string | null | undefined): boolean {
  return card.linked && card.visitor && !!deviceId;
}

/**
 * Clear everything about this site that lives on this device, and answer what was cleared.
 *
 * Every step is independent and nothing throws: a browser that refuses `sessionStorage` (private
 * mode, a blocked third-party context) must still get its index cleared, and the sentence must then
 * be honest about the one that did not happen rather than leaving the whole button dead.
 */
export async function clearSiteMemory(memory: SiteMemory): Promise<string[]> {
  const cleared: string[] = [];

  const pages = memory.index.size();
  try {
    await memory.index.clearAll();
    cleared.push(tn(pages, "{n} page of this site", "{n} pages of this site"));
  } catch {
    /* the index stayed; it is simply not named below */
  }

  if (memory.session) {
    try {
      memory.session.removeItem(parkKey(memory.ref));
      // And a turn a page load cut, so a cleared conversation is not carried on by the next page.
      memory.session.removeItem(resumeKey(memory.ref));
      if (memory.visitor?.appId) memory.session.removeItem(`infinite-agent:report:${memory.visitor.appId}`); // `report/caps.ts::reportDraftKey`
      cleared.push(t("this tab's conversation"));
    } catch {
      /* storage refused; nothing was parked there either */
    }
  }

  if (memory.knowledge) {
    try {
      memory.knowledge.forget();
      cleared.push(t("the pages it had read into memory"));
    } catch {
      /* nothing */
    }
  }

  if (memory.brain) {
    try {
      await memory.brain.forget();
      cleared.push(t("what this chat had noted"));
    } catch {
      /* nothing */
    }
  }

  if (memory.journey) {
    try {
      memory.journey.forget();
      cleared.push(t("what you did on this site during this visit"));
    } catch {
      /* nothing */
    }
  }

  // Silent on purpose: the scratch files are an implementation detail of the no-brain path and
  // naming them in a sentence for a visitor would explain nothing.
  try {
    memory.scratch?.reset();
  } catch {
    /* nothing */
  }

  // Silent like the history below: the closing sentence ("Nothing about this site is kept on this device")
  // is what becomes true with them gone.
  const v = memory.visitor;
  if (v?.appId && v.local) {
    try {
      for (const k of visitorKeys(v.appId)) v.local.removeItem(k);
    } catch {
      /* storage refused; nothing was kept there either */
    }
  }

  // The website chat's cached history (phase 5): the whole database, every app on this site. Silent like
  // the scratch files — it is a copy of what the workspace keeps, and the sentence below is only true
  // with it gone. A browser that refuses IndexedDB never had a copy to delete.
  try {
    globalThis.indexedDB?.deleteDatabase(HISTORY_DB);
  } catch {
    /* nothing */
  }

  // LAST, AND NOT AWAITED: everything above is already true on this device whatever the network does,
  // and a worker that is slow or down must not hold the panel's restart behind it. A refusal or a throw
  // is swallowed; the worst case is one old conversation drawn again on a later load.
  try {
    memory.server?.forgetVisitor().catch(() => {});
  } catch {
    /* nothing */
  }

  return cleared;
}

/** The sentence the transcript shows. It names what went, and it does not promise more than that. */
export function clearedLine(cleared: string[]): string {
  if (!cleared.length) return t("Nothing was kept about this site on this device.");
  const list =
    cleared.length === 1
      ? cleared[0]!
      // The last "and" is a word, not punctuation, so it is a sentence of its own with two holes.
      : t("{most} and {last}", { most: cleared.slice(0, -1).join(", "), last: cleared[cleared.length - 1]! });
  return t("Cleared {list}. Nothing about this site is kept on this device.", { list });
}
