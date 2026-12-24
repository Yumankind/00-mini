/**
 * THE LINK TO AN OVERBLAST WORKSPACE, as a value.
 *
 * A workspace's credits answer this agent's visitors only when TWO people said yes, in a fixed order:
 * the workspace's owner OFFERS from the console, and this agent's owner ACCEPTS here, in the one
 * browser that holds the link key. This file is the pure half of that — the shapes, the clock and the
 * console address — and `state/workspace-link.ts` is the half that makes the calls.
 *
 * ── WHY THERE IS NO WORKSPACE ID ANYWHERE IN HERE ──────────────────────────────────────────────
 *
 * There used to be a text box in the owner panel that wrote `overblastCid` straight into the app's
 * row, and the deployed worker now answers `409 link_needs_workspace` to any value typed into it. A
 * typed id was never a consent: it named a workspace whose owner had not agreed to pay for anything.
 * So the cid is not modelled here at all. What this side ever learns about the workspace is its NAME,
 * which is the whole defence against the one attack the offer-then-accept order leaves open — a
 * stranger offering a link to somebody else's agent — because a name on the screen is what lets the
 * owner say "that is not mine" before pressing Accept.
 *
 * That paragraph is about the LINK OFFER and nothing else. It is not about `consoleUrl` below, whose
 * `workspace=` names the workspace this browser is ALREADY connected to — an id the console itself
 * gave us at the end of its own sign-in (`state/activate-brain.ts::activateWorkspaceId`), never one
 * anybody typed, and one that grants nothing on either side. See `consoleUrl`.
 *
 * ── THE STATES ARE THE WORKER'S, NOT A GUESS ───────────────────────────────────────────────────
 *
 * `GET /infinite/apps/:id/overblast` answers `none`, `offered` or `active`, and an expired offer and a
 * revoked link both read as `none` there. The two extra states below are this side's: `unknown` for
 * "nothing has been read yet", and `expired` for an offer this browser has been watching run out —
 * the worker would call it `none` on the next read, and saying "that offer ran out" is a different
 * sentence from "there is no offer" for somebody who has just come back from the console.
 */

/** What `GET /apps/:id/overblast` answers. `linkId` and `expiresAt` are filled only for an offer. */
export interface OverblastLinkAnswer {
  status: "none" | "offered" | "active";
  workspaceName: string | null;
  linkId: string | null;
  expiresAt: string | null;
}

/** The one value the owner panel renders from. Nothing about a link is held anywhere else. */
export type WorkspaceLink =
  | { state: "unknown" }
  | { state: "none" }
  | { state: "offered"; linkId: string; workspaceName: string | null; expiresAt: string }
  | { state: "expired"; workspaceName: string | null }
  | { state: "linked"; workspaceName: string | null; since: string | null }
  /**
   * Website chat phase 2: the agent MOVED to a workspace ("Move this agent to my workspace"). It is the
   * workspace's website chat now, managed there; this browser's key manages it no more, which the worker
   * says on every owner route as `409 workspace_owned`. The snippet on the site stays as it is.
   */
  | { state: "moved"; workspaceName: string | null }
  | { state: "refused"; code: string; message: string };

/** The worker's own id shapes, so a malformed answer never becomes a button that cannot work. */
const LINK_ID = /^iol_[a-z2-7]{20}$/;
const APP_ID = /^iaa_[a-z0-9]{1,48}$/;

/**
 * The answer, read into a state. `now` is passed rather than reached for so the whole of this file
 * is testable without a fake timer.
 *
 * An `offered` row whose `linkId` is missing or malformed reads as `none`: there would be nothing to
 * press Accept with, and an Accept button that cannot send is worse than no card at all.
 */
export function linkFrom(answer: OverblastLinkAnswer, now: number = Date.now()): WorkspaceLink {
  const workspaceName = typeof answer.workspaceName === "string" && answer.workspaceName ? answer.workspaceName : null;
  if (answer.status === "active") return { state: "linked", workspaceName, since: null };
  if (answer.status !== "offered") return { state: "none" };
  const linkId = typeof answer.linkId === "string" ? answer.linkId : "";
  const expiresAt = typeof answer.expiresAt === "string" ? answer.expiresAt : "";
  if (!LINK_ID.test(linkId) || !expiresAt || !Number.isFinite(Date.parse(expiresAt))) return { state: "none" };
  if (Date.parse(expiresAt) <= now) return { state: "expired", workspaceName };
  return { state: "offered", linkId, workspaceName, expiresAt };
}

/**
 * An offer this browser has watched run out. Applied on every read of the state rather than written
 * into it, because the thing that changes is the clock and not the link: nothing has to happen for an
 * offer to expire, which is exactly why a card that kept counting down past zero would lie.
 */
export function withClock(link: WorkspaceLink, now: number): WorkspaceLink {
  if (link.state !== "offered") return link;
  return Date.parse(link.expiresAt) <= now ? { state: "expired", workspaceName: link.workspaceName } : link;
}

/**
 * Whole minutes left to accept, never below zero and never above the worker's own 30-minute window.
 * Rounded UP, so the last partial minute reads as "1 minute left" rather than as "0".
 */
export function minutesToAccept(expiresAt: string, now: number = Date.now()): number {
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return 0;
  return Math.max(0, Math.ceil((at - now) / 60_000));
}

// ── Where the offer is made ─────────────────────────────────────────────────────────────────────

/**
 * The Overblast console. The offer is made on ITS websites page and never here: this app has no
 * Overblast session and must not ask for one, so the button is a link out.
 *
 * Written down once, for the reason `src/mac/config.ts` writes the relay origin down once — and read
 * through a function so a build can point it somewhere else (`VITE_OVERBLAST_CONSOLE` in
 * `.env.example`). `off`, an empty value or an `.invalid` host answers `""`, and the panel then says
 * where to go instead of offering a link that goes nowhere.
 */
export const OVERBLAST_CONSOLE = "https://console.overblast.app";

function envConsole(): string | undefined {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_OVERBLAST_CONSOLE;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** The console's origin, or `""` when this build has none. */
export function consoleOrigin(raw: string = envConsole() ?? OVERBLAST_CONSOLE): string {
  if (raw === "off") return "";
  try {
    const { origin, hostname } = new URL(raw);
    if (hostname.endsWith(".invalid")) return "";
    return origin;
  } catch {
    return "";
  }
}

/**
 * THE PATH IS WRITTEN HERE AND NOWHERE ELSE. A component spelling a console URL would be a second
 * copy of an address that moves with `VITE_OVERBLAST_CONSOLE`; and no plan is named on this side at
 * all, because that page names them, with their prices, from what the worker serves it.
 */
export const CONSOLE_PLANS_PATH = "/features";

/**
 * The console page the social channels are connected and posted from: `<console>/social`.
 *
 * It is where an ACTIVE channel chip on the Mini's Overblast card goes (`lib/workspace-comms.ts`): a
 * channel that is on has a place it is used, and that place is the console. An inactive chip goes to
 * `CONSOLE_PLANS_PATH` instead, because there is nothing to use yet and the only question left is
 * how it is turned on.
 */
export const CONSOLE_SOCIAL_PATH = "/social";

/**
 * `<console>/ai-cloud` — everything a workspace's AI is configured from, in one page.
 *
 */
export const CONSOLE_AI_CLOUD_PATH = "/ai-cloud";

/**
 * Somebody with three workspaces pressed Upgrade on the Mini and landed on the console's features
 * page for whichever workspace it had selected last — which is usually not the one whose credits are
 * answering in this browser. So every console link the Mini draws now carries the connected
 * workspace's id, and the console selects it on load and strips the parameter off its own address
 * bar. It survives the login round trip, so a link pressed by a signed-out browser still arrives in
 * the right place.
 *
 * NOTHING IS GRANTED BY IT, for `offerPageUrl`'s reason: it is an id, not a credential. A console
 * that is signed in as somebody who does not reach that workspace simply ignores it, exactly as it
 * ignores a workspace deleted yesterday.
 */
export const CONSOLE_WORKSPACE_PARAM = "workspace";

/**
 * A CONSOLE URL, WITH OR WITHOUT THE WORKSPACE ON IT. Every link in this file is built here.
 *
 * `path` may carry a query of its own (`/login?redirect=/credits`) and the workspace is MERGED into
 * it rather than replacing it. An absent, empty or whitespace id leaves the address exactly as the
 * page's own path spells it — a browser with no workspace connected has nothing to say about one,
 * and `?workspace=` with nothing after it would be a parameter the console has to defend against.
 *
 * Null on a build with no console origin, like every link here: a button with nowhere to go is worse
 * than no button.
 */
export function consoleUrl(
  path: string,
  computerId?: string | null,
  base: string = consoleOrigin(),
): string | null {
  if (!base) return null;
  try {
    const url = new URL(path, base);
    const cid = typeof computerId === "string" ? computerId.trim() : "";
    if (cid) url.searchParams.set(CONSOLE_WORKSPACE_PARAM, cid);
    return url.toString();
  } catch {
    return null;
  }
}

export function plansPageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consoleUrl(CONSOLE_PLANS_PATH, computerId, base);
}

export function socialPageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consoleUrl(CONSOLE_SOCIAL_PATH, computerId, base);
}

/** `<console>/ai-cloud?workspace=<cid>` — the whole AI page for the workspace this browser is on. */
export function aiCloudPageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consoleUrl(CONSOLE_AI_CLOUD_PATH, computerId, base);
}

/**
 * THE THREE PAGES AN OVERBLAST BRAIN IS TURNED ON FROM — sign in, make a workspace, buy credits.
 *
 * They are the console's own funnel, spelled exactly as `overblast-webconsole/utils/post-auth-route.ts`
 * spells it: `TOP_UP_PATH = '/credits'`, `ONBOARDING_PATH = '/welcome'` with `ONBOARDING_NEXT_PARAM
 * = 'next'`, and `/login` with the `?redirect=` that `pages/login.vue` reads. They live here for the
 * reason `CONSOLE_PLANS_PATH` does: one copy of an address that moves with `VITE_OVERBLAST_CONSOLE`.
 *
 * ── WHY THE RETURN TRIP IS THE CONSOLE'S, NOT OURS ─────────────────────────────────────────────
 *
 * `?redirect=` and `?next=` both go through the console's `safeRedirect`, which accepts an INTERNAL
 * path and refuses everything else — a deliberate defence, and it means this app cannot hand the
 * console a way back to this origin the way `/website-chat?app=…&return=…` can (that page has its own
 * validator, and it is the only one that does). So the continuation we can ask for is the next step
 * of the console's own funnel, and the way back here is the person's own tab: the modal is still
 * open behind the new one, and `state/activate-brain.ts` picks the thread up when this tab is looked
 * at again. Asking the console for an external return would need a `return=` on `/login`, which is
 * somebody else's decision to make.
 *
 * Each is null on a build with no console origin, and the modal then says so instead of drawing a
 * button that goes nowhere.
 */
export const CONSOLE_SIGN_IN_PATH = "/login";
export const CONSOLE_WORKSPACE_PATH = "/welcome";
export const CONSOLE_CREDITS_PATH = "/credits";

/** One page with its own query, plus the workspace when there is one. `consoleUrl` merges the two. */
function consolePage(
  path: string,
  params: Record<string, string>,
  computerId: string | null | undefined,
  base: string,
): string | null {
  const query = new URLSearchParams(params).toString();
  return consoleUrl(query ? `${path}?${query}` : path, computerId, base);
}

/** `<console>/login?redirect=/credits` — and the console's own planner inserts `/welcome` when the
 *  account it just signed in reaches no workspace (`planPostAuth`), so the funnel is never skipped. */
export function signInPageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consolePage(CONSOLE_SIGN_IN_PATH, { redirect: CONSOLE_CREDITS_PATH }, computerId, base);
}

/** `<console>/welcome?next=/credits` — the first-workspace card, handing on to the top-up page. */
export function workspacePageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consolePage(CONSOLE_WORKSPACE_PATH, { next: CONSOLE_CREDITS_PATH }, computerId, base);
}

/** `<console>/credits` — where the packs are priced and bought. No pack is named on this side. */
export function creditsPageUrl(computerId?: string | null, base: string = consoleOrigin()): string | null {
  return consolePage(CONSOLE_CREDITS_PATH, {}, computerId, base);
}

/**
 * `<console>/website-chat?app=<appId>&return=<here>` (the page was `/websites` until the console redesign of 2026-09-25, which now means published sites and only redirects `?app=` here) — the two parameters the console's page reads
 * (`overblast-webconsole/utils/website-link.ts::parseLinkRequest`), so the agent's id is already
 * filled in there and there is one link back afterwards. Null when this build has no console or the
 * id is not an app id: a half-built URL is a page that says "no such agent".
 *
 * NOTHING IS GRANTED BY THIS LINK. It carries an id that is on every snippet this agent has ever been
 * pasted into, and no key, no token and no signature. The console's answer comes back as
 * `?overblast-link=<linkId>`, which is equally powerless: the offer is read from the worker by the
 * signed GET, with the workspace's name on it, and accepting it takes this browser's link key.
 */
export function offerPageUrl(
  appId: string,
  returnUrl: string,
  computerId?: string | null,
  base: string = consoleOrigin(),
): string | null {
  if (!base || !APP_ID.test(appId)) return null;
  const params: Record<string, string> = { app: appId };
  if (returnUrl) params.return = returnUrl;
  // The workspace is accepted here like everywhere else, and `state/workspace-link.ts` passes none:
  // the whole point of that page is CHOOSING which workspace makes the offer, and preselecting the
  // one whose credits already answer in this browser would be an answer to the question being asked.
  return consolePage("/website-chat", params, computerId, base);
}

// ── Moving the agent to a workspace (website chat phase 2) ──────────────────────────────────────

/**
 * IS "MOVE THIS AGENT TO MY WORKSPACE" OFFERED? Only when this browser is signed in to Overblast with a
 * workspace chosen (the move is that workspace owner's act, made with their session), and the agent is
 * not already moved or mid-offer. A pending offer is answered with Accept or Decline first: two ways to
 * say yes on one screen would be one too many. The worker is the judge of everything else (the owner,
 * the plan, the one website chat per workspace) and its refusal is printed with its code.
 */
export function moveOffered(link: WorkspaceLink, signedIn: boolean, workspaceId: string | null | undefined): boolean {
  if (!signedIn || !workspaceId) return false;
  return link.state === "none" || link.state === "unknown" || link.state === "expired" || link.state === "linked";
}
