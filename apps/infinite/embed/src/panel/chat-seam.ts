/**
 * THE SEAM THE CHAT'S EXTRAS ARE BEHIND (`m/chat.js`, 2026-09-27).
 *
 *   · the transcript's stick to the bottom (`panel/stick.ts`) and the scroll on open;
 *   · the waiting bubble's `data-wait` line, which says "Thinking…" and never a tool's id;
 *   · the full-screen phone sheet itself, in the shared stylesheet, so the first open does not jump;
 *   · the old outline (`page/dom-bridge.ts`), which the module's guide replaces once it is here.
 *
 * WHAT IS LEFT HERE MAY ONLY EVER BE `import type` OF `embed/src/chat/` (the bundle-budget test walks it).
 */

import type { AgentEvent } from "@00/agent-runtime";
import type { PageBridge } from "../page/bridge.js";
import type { FaceHandle } from "./avatar-seam.js";
import type { Connection } from "../registry/connection.js";
import { CHAT_MODULE, loadModule } from "../modules.js";

/** What the panel lends the module: its places, its open state and its face. Nothing else. */
export interface ChatHost {
  /** The `.mini` element: the guide's face and ring are fixed children of it, inside the shadow root. */
  wrap: HTMLElement;
  panel: HTMLElement;
  /** The transcript. */
  body: HTMLElement;
  /**
   * The page bridge the tools share. The module wraps its `highlight`, `scrollTo` and `clearHighlights`
   * in place, so `page_highlight` and the no-brain "where is" path both get the guide.
   */
  page: PageBridge;
  setOpen(next: boolean): void;
  isOpen(): boolean;
  /** To the bottom of the transcript, unless the visitor scrolled up to read (`panel/stick.ts`). */
  down(): void;
  /** A small copy of the header's face, for the guide. */
  face(host: HTMLElement): FaceHandle;
  /** Getters, not copies: the panel's language may land after the module does. */
  language(): string | null;
  translations(): Record<string, string>;
  /**
   * The chat's connection, or null on a panel the loader gave none. A getter: the loader hands it over
   * right after the panel is built, which is before any open can have mounted this module.
   */
  connection(): Connection | null;
  /**
   * The module's markdown renderer (`src/lib/markdown-lite.ts`), handed to the panel as it mounts: the panel renders
   * every answer row already drawn as text and every one after it (2026-10-15, out of `e.js`). Optional, so an
   * older module that does not hand one over leaves the rows as text.
   */
  markdown?(render: (markdown: string) => string): void;
}

export interface ChatHandle {
  opened(): void;
  closed(): void;
  /**
   * Every runtime event of a turn, with the bubble it streams into (`null` once it has settled). The
   * module writes the tool's human line into the bubble's `data-wait` and draws a card for an answer
   * it knows the shape of.
   */
  event(event: AgentEvent, live: HTMLElement | null): void;
  /**
   * The module's part of the empty panel, drawn again after "Clear memory" (`panel.ts::drawIntro`): on our
   * own sites, the promo banner. Optional, so a module from an older build is simply left out of it.
   */
  intro?(): void;
}

export interface ChatModule {
  mountChat(host: ChatHost): ChatHandle;
}

export function loadChatModule(productHost: string): Promise<ChatModule | null> {
  return loadModule<ChatModule>(productHost, CHAT_MODULE);
}
