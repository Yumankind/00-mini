/**
 * THE WORKSPACE BRAIN, AS A `ModelProvider` (§OB2).
 *
 * `POST /infinite/apps/:id/overblast/v1/chat/completions` is OpenAI-compatible and streams, so this
 * is the ordinary `OpenAICompatibleProvider` with one thing filled in: a `fetch` that signs. That is
 * the same shape `packages/agent-models/src/sponsored.ts` uses for sponsoredtokens, and for the same
 * reason. Nothing about signing leaks into the chat code, and nothing about chat leaks into the
 * signing code.
 *
 * ── WHAT THIS SIDE DOES NOT DO ────────────────────────────────────────────────────────────────
 *
 *   · IT SENDS NO CREDENTIAL. There is no key in a visitor's page and there never will be. The
 *     device signature is the credential and the door is what it opens.
 *   · IT NAMES NO MODEL. The worker ignores `model` and uses the workspace's managed one, so the
 *     catalogue here is one opaque row. A picker that showed a vendor's model id would be publishing
 *     a decision that is the platform's, not this website's.
 *   · IT NEVER HANDLES THE PERSONA. `social/{cid}/system-prompt.md` is inserted by the worker, after
 *     the client's own first system message, and no route sends it back. So there is nothing here to
 *     store, nothing to echo and nothing for a visitor to read back: the only system message this
 *     provider ever sends is the light agent's own rules, which the site's owner wrote and the
 *     visitor could read in the page source anyway.
 *
 * ── A REFUSAL IS THE END OF THE WORKSPACE BRAIN FOR THIS VISIT ────────────────────────────────
 *
 * Every cap in §OB2's table refuses by name, and the contract's answer is to fall through to the
 * next provider and, in the end, to level 0. `onRefusal` is how that is done: the caller is handed
 * the code and the sentence, drops this provider, and the panel goes on answering from the site's
 * own index. It is deliberately not a retry: a browser over its daily cap is over it for the day.
 */

import { OpenAICompatibleProvider } from "@00/agent-models";
import type { FetchLike, ModelInfo, ModelProvider, Readiness } from "@00/agent-models";
import { fitBody } from "./fit-body.js";
import { WORKSPACE_QUIET, asRefusal, doorUrl, refusalCode, refusalSentence, type WorkspaceDoor, type WorkspaceRefusal } from "./wire.js";

/** The provider id §OB2 fixes, and the one the router's order (`sponsored`, then this) is written in. */
export const OVERBLAST_PROVIDER_ID = "overblast";

/**
 * The one row the door offers, spelled the way the worker's `BRAIN_MODEL_ROW` spells it.
 *
 * `class: "strong"` because the door answers BOTH of the runtime's classes from one managed model,
 * and an empty catalogue means `strong` anyway (the cloud-agents contract revision of 2026-09-10);
 * so of the two words, that is the one that is never wrong here.
 */
export const WORKSPACE_MODEL: ModelInfo = {
  id: "workspace",
  label: "Workspace brain",
  class: "strong",
  local: false,
  supportsTools: true,
};

export interface WorkspaceProviderOptions {
  door: WorkspaceDoor;
  /**
   * The card's `overblast.brain`: whether THIS host has a brain to forward to at all. Read as a
   * function so a card re-read mid-visit is honoured without rebuilding the provider.
   */
  brainReady: () => boolean;
  /** Told once per refusal, with the code for a decision and the sentence for the visitor. */
  onRefusal?: (refusal: WorkspaceRefusal) => void;
  /**
   * THE DEVICE CHALLENGE: a device registered before
   * the challenge existed is answered `403 device_unverified`; this proves one in the background and
   * says whether the retry may go. Absent ⇒ the refusal travels like any other.
   */
  verify?: () => Promise<boolean>;
}

/**
 * The signing transport.
 *
 * A browser with no device signs nothing, and that is answered HERE as a 401 rather than by sending
 * an unsigned request: the worker would refuse it, and the round trip would teach nobody anything.
 * The body is taken as the string the provider built, never re-serialised, because the signature is
 * over those exact bytes (`wire.ts` says the same thing where it says it about a payload object).
 */
export function signingFetch(opts: WorkspaceProviderOptions): FetchLike {
  const { door } = opts;
  return async (input, init) => {
    const method = (init?.method ?? "POST").toUpperCase();
    const body = typeof init?.body === "string" ? fitBody(init.body) : "";
    if (init?.body !== undefined && typeof init.body !== "string") {
      // The sponsored transport refuses this by name for the same reason: a stream cannot be hashed
      // and then sent, so a signature over it would be a signature over content nobody saw.
      throw new Error("the workspace brain door can only sign a string body");
    }
    const headers = await door.sign({ method, url: input, body });
    if (!headers) {
      const refusal = {
        door: "brain" as const,
        code: "not_registered",
        sentence: refusalSentence({ status: 401, body: { code: "not_registered" } }),
      };
      opts.onRefusal?.(refusal);
      return new Response(JSON.stringify({ code: "not_registered", error: { message: refusal.sentence, code: "not_registered" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }
    let res: Response;
    try {
      res = await door.fetchImpl(input, {
        ...init,
        ...(body ? { body } : {}),
        mode: "cors",
        credentials: "omit",
        headers: { ...(init?.headers as Record<string, string> | undefined), ...headers },
      });
    } catch (err) {
      // THE REQUEST NEVER ARRIVED (offline, a dropped connection): said as `network`, so the panel marks
      // the visitor's line NOT SENT with Retry (`panel/send-state.ts`) instead of losing it.
      opts.onRefusal?.(asRefusal({ status: 0, body: { code: "network", error: String(err) } }, "brain"));
      throw err;
    }
    // A DEVICE OLDER THAN THE CHALLENGE (2026-09-27): verified once, in place, and the same request
    // sent again, signed afresh (a signature is single-use). Not verified ⇒ the refusal below, as before.
    if (res.status === 403 && opts.verify) {
      const asked = await res
        .clone()
        .json()
        .then((b: unknown) => (b && typeof b === "object" ? (b as Record<string, unknown>) : {}))
        .catch(() => ({}) as Record<string, unknown>);
      if (asked.code === "device_unverified" && (await opts.verify().catch(() => false))) {
        const again = await door.sign({ method, url: input, body });
        if (again) {
          res = await door.fetchImpl(input, {
            ...init,
            ...(body ? { body } : {}),
            mode: "cors",
            credentials: "omit",
            headers: { ...(init?.headers as Record<string, string> | undefined), ...again },
          });
        }
      }
    }
    if (!res.ok) {
      // Read the refusal out of a CLONE: the provider is about to read the same body to build its
      // own error, and a body can only be read once.
      const answer = await res
        .clone()
        .text()
        .then((text): Record<string, unknown> => {
          try {
            const parsed: unknown = text ? JSON.parse(text) : {};
            return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
          } catch {
            return {};
          }
        })
        .catch(() => ({}) as Record<string, unknown>);
      // A 429's wait may be in the header only: the composer's countdown reads it either way.
      const header = Number(res.headers.get("retry-after"));
      if (answer.retryAfter === undefined && header > 0) answer.retryAfter = header;
      opts.onRefusal?.(asRefusal({ status: res.status, body: answer }, "brain"));
    }
    return res;
  };
}

/**
 * The provider §OB2 names, over the door of §OB2.
 *
 * `requiresApiKey: false` because the credential is the signature; readiness is the CARD's answer,
 * because the card is what says this host serves the door at all and a newer embed against an older
 * worker must stay at the level it has rather than calling a route that answers 404.
 */
export function createOverblastEmbedProvider(opts: WorkspaceProviderOptions): ModelProvider {
  const readiness = async (): Promise<Readiness> => {
    if (!opts.brainReady()) {
      // The same sentence every other way a workspace can be quiet gets: to a visitor, a host with no
      // upstream and a workspace out of credits are one fact, and it is the second half that matters.
      return { ready: false, reason: "credential", detail: WORKSPACE_QUIET() };
    }
    const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
    if (nav && nav.onLine === false) return { ready: false, reason: "offline" };
    return { ready: true };
  };
  return new OpenAICompatibleProvider({
    id: OVERBLAST_PROVIDER_ID,
    baseUrl: doorUrl(opts.door, "/v1"),
    requiresApiKey: false,
    catalog: [WORKSPACE_MODEL],
    defaultModel: WORKSPACE_MODEL.id,
    fetch: signingFetch(opts),
    readiness,
  });
}

/** True when a refusal means this provider is done for the visit rather than out for a moment. */
export function refusalIsFinal(code: string): boolean {
  return code !== "rate_limited" && code !== "network" && code !== "upstream_error";
}

/** The code of one answer, for a caller that has a body and not a `Response`. */
export { refusalCode };
