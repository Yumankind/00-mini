/**
 * THE TWO HOST LISTS, AND THE ONE PLACE THAT WRITES THEM.
 *
 * THREE RULES THIS MODULE EXISTS TO KEEP:
 *
 * 1. **The exact host, never a wildcard.** An approval appends what the URL's hostname actually was.
 *    `*.example.com` is a sentence a person may type on the settings screen, with the whole list in
 *    front of them; it is not something a dialog about one URL may infer on their behalf.
 * 2. **Reading and sending are two lists.** `allow` for `http_get`, `allowPost` for `http_post`, and
 *    nothing here ever copies between them. The package enforces the same split (`hostAllowed` vs
 *    `postAllowed`); this is the half that decides what gets written.
 * 3. **One writer.** Everything goes through `saveSettings`, so the settings document, the live
 *    policy the tools hold (`syncNetworkPolicy` in runtime/bootstrap.ts) and this screen cannot
 *    drift apart. Nothing here mutates a policy directly.
 *
 * WHY IT ALSO ANSWERS THE DIALOG rather than leaving that to the component: the modal's two host
 * buttons are "write the host, then resolve the waiting promise", in that order, and a component
 * that did it the other way round would let the next tool call race the write it depends on. One
 * async function, ordered once, tested once.
 */
import { computed, ref } from "vue";
import { agent } from "./agent.js";
import { answer } from "./approvals.js";

/** What a list entry is allowed to look like: a hostname, or `*.` and a hostname, or `*`. */
const HOST_RE = /^(?:\*|(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)$/;

/** Which list a host is being added to. The word is the tool's, so a caller cannot mean the wrong one. */
export type HostList = "get" | "post";

const getHosts = ref<string[]>([]);
const postHosts = ref<string[]>([]);

/** The person's reading list, as the settings screen draws it. */
export const allowedHosts = computed(() => getHosts.value);
/** The person's sending list. Separate on screen as it is separate in the policy. */
export const allowedPostHosts = computed(() => postHosts.value);

/** Re-read the agent's settings. Safe before boot: both lists stay empty, which is the real default. */
export function syncNetworkHosts(): void {
  const network = agent.value?.settings().network;
  getHosts.value = [...(network?.allow ?? [])];
  postHosts.value = [...(network?.allowPost ?? [])];
}

/**
 * A host as it goes ON a list: lower-cased, with the port and any stray scheme taken off.
 *
 * A PORT IS DROPPED rather than kept, because the matcher has no notion of one (`hostAllowed`
 * compares hostnames), so an entry that carried `:8080` would sit on the list looking like a
 * permission and match nothing at all. `null` is "this is not a host", which is what an empty field
 * and a pasted sentence both are.
 */
export function normaliseHost(raw: string): string | null {
  let text = raw.trim().toLowerCase();
  if (!text) return null;
  if (text.includes("://")) {
    try {
      text = new URL(text).hostname;
    } catch {
      return null;
    }
  }
  text = text.replace(/^\/+/, "").split("/")[0]!.replace(/:\d+$/, "").replace(/\.$/, "");
  if (!text || text.length > 253) return null;
  return HOST_RE.test(text) ? text : null;
}

/**
 * The host an APPROVAL may add — the hostname of the URL that is about to be dialled, and only that.
 *
 * Rule 1 of the module header lives here: a wildcard is never inferred from a URL, so approving
 * `https://api.example.com/x` puts `api.example.com` on the list and leaves `example.com` and
 * `*.example.com` alone. (`hostAllowed` does cover subdomains of a listed host, which is why adding
 * the narrower name is the conservative choice and not merely the literal one.)
 */
export function hostOfUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function listOf(which: HostList): string[] {
  return which === "post" ? postHosts.value : getHosts.value;
}

/** Write both lists back through the one writer, and repaint. */
async function writeLists(next: { allow: string[]; allowPost: string[] }): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  await owned.saveSettings({ ...owned.settings(), network: { allow: next.allow, allowPost: next.allowPost } });
  syncNetworkHosts();
}

/**
 * Put a host on one of the lists. Already there — or not a host at all — and nothing is written.
 *
 * Returns the host that was added, or `null`, so a caller can say what it did without parsing the
 * lists again. Idempotent on purpose: a person who presses "always" twice on two calls to the same
 * host has not asked for two entries.
 */
export async function allowHost(which: HostList, raw: string): Promise<string | null> {
  const host = normaliseHost(raw);
  if (!host) return null;
  const current = listOf(which);
  if (current.includes(host)) return host;
  const allow = which === "get" ? [...getHosts.value, host] : [...getHosts.value];
  const allowPost = which === "post" ? [...postHosts.value, host] : [...postHosts.value];
  await writeLists({ allow, allowPost });
  return host;
}

/** Take a host off one of the lists. The settings screen's remove button, and nothing else. */
export async function forgetHost(which: HostList, host: string): Promise<void> {
  const allow = which === "get" ? getHosts.value.filter((h) => h !== host) : [...getHosts.value];
  const allowPost = which === "post" ? postHosts.value.filter((h) => h !== host) : [...postHosts.value];
  if (allow.length === getHosts.value.length && allowPost.length === postHosts.value.length) return;
  await writeLists({ allow, allowPost });
}

/**
 * THE DIALOG'S "ALWAYS" BUTTON, both of them: remember the host, THEN let the call through.
 *
 * The order is the whole function. `answer()` resolves the promise the agent loop is blocked on, and
 * the very next thing that loop may do is call the same tool again — so the write has to have landed
 * before the waiter is released, or the second call re-asks about a host the person just approved.
 *
 * It resolves with a plain `{ allowed: true }` and never `remember: "always"`: that word is the
 * RUNTIME's, scoped to the tool, and it would turn one host's approval into a standing yes for every
 * host on the web. The stickiness is the list, not the permission record.
 */
export async function allowHostAndAnswer(id: number, which: HostList, url: unknown): Promise<string | null> {
  const host = hostOfUrl(url);
  const added = host ? await allowHost(which, host) : null;
  answer(id, { allowed: true });
  return added;
}

/** Test seam: these lists are module state, and a suite must be able to start from empty. */
export function resetNetworkHosts(): void {
  getHosts.value = [];
  postHosts.value = [];
}
