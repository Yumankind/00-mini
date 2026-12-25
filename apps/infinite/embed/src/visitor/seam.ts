/**
 * THE SEAM THE WEBSITE CHAT'S VISITOR SIDE IS BEHIND.
 *
 * `m/visitor.js` is the card and the hours, the history, the name and email, the menu and the basket,
 * the forms with pictures and free times, the pinned task strip and the human check. All of it needs a
 * site LINKED to a workspace whose worker serves the visitor door (`card.overblast.visitor`), so a site
 * with no workspace never fetches a byte of it, and `e.js` carries this file: types and one loader.
 *
 * WHAT IS LEFT HERE MAY ONLY EVER BE `import type` OF THE FOLDER'S MODULE FILES
 * (`test/embed/bundle-budget.test.ts` walks the graph and fails on a value import of them).
 */

import type { VisitorSurface } from "../panel/panel.js";
import type { WorkspaceDoor } from "../overblast/wire.js";
import type { OverblastCard } from "../registry/client.js";
import type { SiteConfig } from "../site-config.js";
import type { IdentityClaim } from "./prefill.js";
import type { WornBrand } from "../panel/brand-wear.js";
import { VISITOR_MODULE, loadModule } from "../modules.js";

export interface MountVisitorOptions {
  door: WorkspaceDoor;
  surface: VisitorSurface;
  card: OverblastCard;
  config: SiteConfig;
  /**
   * The site-config envelope's `header` as the worker resolved it, RAW, when its answer is the
   * settings in force; read here (`readHeaderEnvelope`) and drawn at mount. Absent for any other carrier.
   */
  header?: unknown;
  productHost: string;
  /** The host page's claim about who the visitor is, read afresh (`identify()` may change it). */
  identity: () => IdentityClaim;
  /** Team line ids already in the transcript (the reply poll drew them): history skips them. */
  teamShown: Set<string>;
  /** `m/visitor.js` is another bundle: hand it the language the panel already speaks. */
  language: string | null;
  translations: Record<string, string>;
  fetchImpl?: typeof fetch;
  /**
   * The brand `/info` resolved, to keep for this app's next load (`panel/brand-wear.ts`); the module has already
   * worn it. Absent on a loader that keeps nothing.
   */
  keepBrand?: (brand: WornBrand) => void;
}

export interface VisitorHandle {
  /** A new claim from the host page (`InfiniteAgent.identify`). Sent once per change. */
  identify(): void;
  /** The panel opened (history on the first open, the strip on every one) or closed (the strip stops). */
  opened(): void;
  closed(): void;
  /** Before the first open (the loader's prefetch): the card and this device's copy of the history, read only. */
  warm?(): void;
  /** The agent filed or changed something: "Your requests" is read again now, not at its next 30 seconds. */
  refreshRequests?(): void;
  /** "Forget me": this browser is nobody now. Its requests, their open screens and every half-typed form go, at once. */
  forgotten?(): void;
  /** Settles once the basics and this device's copy of the history are drawn: what an open waits on. */
  ready?(): Promise<void>;
}

export interface HumanCheckOptions {
  surface: VisitorSurface;
  productHost: string;
  siteKey: string;
}

export interface VisitorModule {
  mountVisitor(opts: MountVisitorOptions): VisitorHandle;
  /** Run Turnstile on the embed's own origin and answer the token, or null when it did not pass. */
  runHumanCheck(opts: HumanCheckOptions): Promise<string | null>;
}

export function loadVisitorModule(productHost: string, onError?: (message: string) => void): Promise<VisitorModule | null> {
  return loadModule<VisitorModule>(productHost, VISITOR_MODULE, onError);
}
