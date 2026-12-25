/**
 * THE DOOR A LINKED EMBED KNOCKS ON (§OB2, §OB3, §OB3b, §OB4), and the one place its refusals are
 * turned into sentences a visitor reads.
 *
 * Every call in this folder is a path under `/infinite/apps/:id/overblast/*` and nothing else. The
 * workspace's own id is deliberately NOT here: the card never carries it (§OB1 says why), and the
 * embed does not need it, because the app in the path is what the worker resolves the link from.
 *
 * ── THE CREDENTIAL IS THE SIGNATURE ───────────────────────────────────────────────────────────
 *
 * There is no key. The caller is the visitor's device, proved with the same five headers the inbox
 * is called with (`registry/device.ts`), on an origin the app allows. So `sign` is injected: the
 * private key lives in `m/registry.js` and is non-extractable, and nothing in this folder ever sees
 * it. A browser with no device yet signs nothing, and every door answers `not_registered` here
 * rather than sending an unsigned request the worker would refuse anyway.
 *
 * ── A REFUSAL IS A SENTENCE, NEVER A STATUS ───────────────────────────────────────────────────
 *
 * §OB2: "Every refusal falls through to the next provider, and in the end to level 0, which still
 * answers from the site search. A linked site never shows a dead panel." So every code the worker
 * can answer with has a line here, in the visitor's language, and a code this build has never heard
 * of falls back to the worker's own sentence rather than to a number. What a caller DOES with the
 * sentence is its own business: the provider drops the workspace brain, a tool reports it to the
 * model, and the panel says it once.
 */

import { currentLanguage, t } from "../../../src/i18n/i18n.js";

/**
 * THE ONE LINE FOR EVERY WAY A WORKSPACE CAN BE UNABLE TO ANSWER: out of credits, spending locked,
 * the platform's brake on, no upstream, a browser with no device yet, or a code this build has never
 * heard of with nothing of its own to say. To the visitor they are all the same fact, and the second
 * half of the sentence is the one that matters: the site itself is still answering.
 */
export const WORKSPACE_QUIET = (): string =>
  t("The workspace cannot answer just now, so I am working from this site's own pages.");

/** What one linked app's doors need to be called. `sign` answers null where there is no device. */
export interface WorkspaceDoor {
  /** The registry base, no trailing slash (`registry/api-base.ts` is the only place it is named). */
  base: string;
  appId: string;
  fetchImpl: typeof fetch;
  sign(input: { method: string; url: string; body: string }): Promise<Record<string, string> | null>;
}

/** `<base>/apps/<id>/overblast<suffix>` — the only URL shape this folder builds. */
export function doorUrl(door: Pick<WorkspaceDoor, "base" | "appId">, suffix: string): string {
  return `${door.base}/apps/${encodeURIComponent(door.appId)}/overblast${suffix}`;
}

export interface DoorAnswer {
  /** 0 when the request never went out, which is the same thing to a visitor as a 503. */
  status: number;
  body: Record<string, unknown>;
}

/** The code a refusal carries, wherever the worker put it (`{ code }` and `{ error: { code } }`). */
export function refusalCode(body: Record<string, unknown>): string {
  if (typeof body.code === "string") return body.code;
  const error = body.error;
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const inner = (error as Record<string, unknown>).code;
    if (typeof inner === "string") return inner;
  }
  return "";
}

/** The worker's own sentence, wherever it put it. Used only for a code this build does not know. */
export function refusalDetail(body: Record<string, unknown>): string {
  if (typeof body.error === "string") return body.error;
  const error = body.error;
  if (error && typeof error === "object" && !Array.isArray(error)) {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string") return message;
  }
  return "";
}

/**
 * ONE LINE PER REFUSAL, and they are the embed's words rather than the wire's.
 *
 * The four caps of §OB2's table, the two of §OB3b, the link itself, and every way a workspace can
 * be unable to pay or answer. Each says the same two things: what happened, and that the site still
 * answers from its own pages, because that is what is true the moment the sentence is shown.
 *
 * THEY ARE FEWER THAN THE CODES, DELIBERATELY. "This browser has asked too much today" and "this
 * website has" are two different facts about a meter and ONE fact to the person reading it, and every
 * sentence here is a sentence 32 translators have to be given. So the codes that mean the same thing
 * to a visitor share a line, and the ones that mean something they can act on keep their own.
 */
export function workspaceRefusalLine(code: string): string | null {
  switch (code) {
    case "rate_limited":
      return t("That is a lot of questions at once. Give it a moment, and I will answer from this site's pages meanwhile.");
    case "device_daily_cap":
    case "app_daily_cap":
      return t("This website has answered as much as it does in a day. I can still search its pages for you.");
    case "device_task_cap":
      return t("This browser has sent as many requests as this website takes in a day. Try again tomorrow, or leave a message.");
    case "tasks_off":
      return t("This website does not take requests through its agent.");
    case "credits_exhausted":
    case "spend_locked":
    // THE WORKSPACE'S AI REGION could not serve the turn (the regional host, the model, a feature):
    // the owner's to fix, and never a sentence about regions to a visitor.
    case "region_unavailable":
    case "region_refused":
    case "region_unreadable":
    case "model_not_in_region":
    case "region_not_supported":
    case "brain_paused":
    case "brain_off":
    case "brain_unavailable":
    case "balance_unavailable":
    case "upstream_error":
    case "not_registered":
      return WORKSPACE_QUIET();
    case "human_check":
    case "human_check_failed":
    case "device_unverified":
      return t("The workspace answers once this browser has passed a quick check. Until then I am answering from this site's own pages.");
    // THE OWNER'S HOURS FOR THE ASSISTANT (agent settings `activeHours`): the same silence WhatsApp keeps, said.
    case "outside_active_hours":
      return t("The assistant does not answer at this hour. Leave a message, and the team will get back to you.");
    case "link_revoked":
      return t("This site is no longer connected to a workspace, so I am answering from its own pages.");
    case "too_large":
      return t("This conversation is too long to go on with. Ask again in a sentence or two.");
    // AN ORDER THE BUSINESS'S PRICE LIST CANNOT PRICE: its lines are in two currencies,
    // or the price list names none. Nothing was filed, and the visitor's way on is the chat, where a
    // person can price it. Not the quiet line: the workspace answered, and "working from the site's
    // pages" would say nothing about the order they just sent.
    case "PRICING":
      return t("This order could not be priced here, so it was not sent. Write what you would like in the chat, and the team will price it.");
    default:
      return null;
  }
}

/**
 * The sentence for one answer: ours where we have one, and otherwise the quiet line. NEVER the worker's
 * own words (owner ruling, 2026-09-27: "the final customer should not get any error message"): those
 * are written for the owner and the logs ("AI processing in the EU region is not available right now"),
 * and a code this embed has no line for is still, to a visitor, the workspace being quiet.
 */
export function refusalSentence(answer: DoorAnswer): string {
  return workspaceRefusalLine(refusalCode(answer.body)) ?? WORKSPACE_QUIET();
}

/**
 * WHAT WENT WRONG WITH A REQUEST, in words a customer can act on (2026-12-25). A form, a basket or a filing that is
 * refused is not "the workspace being quiet": the time is taken, an answer is missing, it is already paid. Until
 * now every one of those read "The workspace cannot answer just now", under a form somebody had just filled in.
 * null for a code that is not about the request.
 */
export function requestRefusalLine(code: string): string | null {
  switch (code) {
    case "AVAILABILITY_CONFLICT":
    case "ASSET_CONFLICT":
    case "changed_since":
      return t("That time is not free any more. Please choose another time.");
    case "OUT_OF_HOURS":
      return t("That is outside the opening hours. Please choose another time.");
    case "TIMING":
    case "date_in_past":
      return t("That date or time does not work. Please choose another one.");
    case "TEMPLATE_VALIDATION":
      return t("One of the answers needs another look, so nothing was sent.");
    case "resource_unavailable":
    case "unavailable_choice":
    case "nobody":
    case "too_many_people":
      return t("That choice is not available. Please pick another one.");
    case "resource_required":
      return t("Choose what to book first.");
    case "AVAILABILITY_UNKNOWN":
    case "calendar_unavailable":
      return t("The calendar cannot be checked right now. Write the time you want in the chat, and the team will confirm it.");
    case "bad_email":
      return t("That email address does not look right.");
    case "already_paid":
      return t("This is already paid.");
    case "nothing_to_pay":
      return t("There is nothing to pay right now.");
    case "payment_unavailable":
      return t("Paying online is not possible right now. The team will tell you how to pay.");
    case "catalog_ordering_disabled":
      return t("Orders are not taken here. Write what you would like in the chat, and the team will help.");
    case "template_archived":
      return t("This form is not offered any more.");
    case "task_payment_locked":
    case "agent_work_locked":
    case "task_not_open":
    case "task_archived":
    case "feedback_read_only":
      return t("This can no longer be changed here. Write in the chat, and the team will help.");
    default:
      return null;
  }
}

/** The codes whose own sentence was written for the customer (`visitor-tasks.ts`): which answer, which item, when. */
const FOR_CUSTOMERS = new Set(["TEMPLATE_VALIDATION", "OUT_OF_HOURS", "AVAILABILITY_CONFLICT", "too_many_people"]);

/** The worker's sentence for the customer, or "": never for a code that is the owner's to read. */
export function wordedForCustomers(body: Record<string, unknown>): string {
  const code = refusalCode(body);
  return FOR_CUSTOMERS.has(code) || (code === "PRICING" && body.pricing === "item_unavailable") ? refusalDetail(body) : "";
}

/**
 * The sentence for a refused form, basket, payment or filing. The caps and the check keep their lines; anything
 * that would have been the quiet line (an outage, a server's own trouble, a code nobody here knows) says the one
 * thing that is true and useful: it was not sent. The worker's detail is English, so it joins an English chat only.
 */
export function requestSentence(answer: DoorAnswer): string {
  const code = refusalCode(answer.body);
  const line = workspaceRefusalLine(code);
  if (line && line !== WORKSPACE_QUIET() && !wordedForCustomers(answer.body)) return line;
  const own = currentLanguage() === null ? wordedForCustomers(answer.body) : "";
  return own || requestRefusalLine(code) || (code === "PRICING" && line) || t("That did not go through, and nothing was sent. Please try again, or write it in the chat.");
}

/** A body that is not JSON is an empty object: every caller reads named fields and nothing else. */
async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    const text = await res.text();
    const parsed: unknown = text ? JSON.parse(text) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * ONE UNSIGNED GET — the tool list alone (§OB3's route says why it needs no signature: there is
 * nothing in it a page could not already read in the embed's own bundle).
 */
export async function readDoor(door: WorkspaceDoor, suffix: string): Promise<DoorAnswer> {
  try {
    const res = await door.fetchImpl(doorUrl(door, suffix), { method: "GET", mode: "cors", credentials: "omit" });
    return { status: res.status, body: await readJson(res) };
  } catch (err) {
    return { status: 0, body: { code: "network", error: String(err) } };
  }
}

/**
 * ONE SIGNED CALL. The body is stringified ONCE and both signed and sent, because a signature is
 * over the exact bytes: a second `JSON.stringify` of the same object is not guaranteed to be the
 * same string, and a request signed over one and sent as the other is refused by the worker with
 * nothing on either side to say why.
 */
export async function callDoor(
  door: WorkspaceDoor,
  method: string,
  suffix: string,
  payload?: unknown,
): Promise<DoorAnswer> {
  const url = doorUrl(door, suffix);
  const body = payload === undefined ? "" : JSON.stringify(payload);
  const headers = await door.sign({ method, url, body });
  if (!headers) return { status: 0, body: { code: "not_registered" } };
  try {
    const res = await door.fetchImpl(url, {
      method,
      mode: "cors",
      // NEVER credentials, for the registry client's own reason: the signature is the only identity
      // a visitor has here, and a cookie would be one the plan says they do not have.
      credentials: "omit",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
      ...(body ? { body } : {}),
    });
    return { status: res.status, body: await readJson(res) };
  } catch (err) {
    return { status: 0, body: { code: "network", error: String(err) } };
  }
}

/**
 * What a caller is told when a door refused: the code for a decision, the sentence for a person, and
 * WHICH DOOR said it.
 *
 * The door matters because the answer to a refusal differs by door and the loader is the only place
 * that knows them all. A brain that refuses is a brain the panel drops, and the site goes on
 * answering from its own index. A tool that refuses has already told the model, in words it can pass
 * on. A transcript that refuses is a conversation that stops being copied to the workspace, and
 * nothing a visitor should ever be told about: it is the team's record, not their conversation.
 */
export type WorkspaceDoorName = "brain" | "tools" | "transcript";

export interface WorkspaceRefusal {
  door: WorkspaceDoorName;
  code: string;
  sentence: string;
  /** A 429's `retryAfter` (seconds), when the worker said: the composer counts it down. */
  retryAfter?: number;
}

export function asRefusal(answer: DoorAnswer, door: WorkspaceDoorName): WorkspaceRefusal {
  return {
    door,
    code: refusalCode(answer.body) || (answer.status === 0 ? "network" : `http_${answer.status}`),
    sentence: refusalSentence(answer),
    ...(typeof answer.body.retryAfter === "number" ? { retryAfter: answer.body.retryAfter } : {}),
  };
}
