/**
 * THE WEBSITE AGENT'S SETTINGS AS STATE — two doors, one read-back, and the facts a screen needs.
 *
 * ── WHICH DOOR, AND WHY THERE ARE TWO ──────────────────────────────────────────────────────────
 *
 *   workspace   `PUT /v1/w/site-config?computerId=&appId=` with the session JWT, where a workspace
 *               is connected and this app is linked to it. It has to be this one: the app's public
 *               bundle is signed with the OWNER'S LINK KEY, which lives in one browser and which no
 *               workspace holds, so a workspace saving settings cannot go through the bundle at all.
 *   owner       `PUT /apps/:id/public-bundle`, signed here, writing `site.json` into the bundle
 *               alongside the published knowledge (`registry/site-settings.ts` does the merge). This
 *               is what a claimed link with no workspace behind it uses, and it is unchanged.
 *
 * THE WORKSPACE IS TRIED FIRST where both are possible, and a refusal there FALLS BACK to the
 * signed bundle when this browser can sign. The reason is a deployment, not a preference: the
 * workspace route is new, an older worker answers 404, and a person whose settings vanished into a
 * route that does not exist yet would have no way of knowing. What they get instead is the same
 * settings saved the other way, which the widget reads second.
 *
 * ── AND THE READ-BACK MATTERS AS MUCH AS THE SAVE ──────────────────────────────────────────────
 *
 * A settings form that always opens empty is a form that invites somebody to publish the defaults
 * over the answers they gave last month, from another browser. So what is LIVE is read on open:
 * `GET /v1/w/site-config` where there is a workspace, and the public `GET /apps/:id/site-config`
 * otherwise, which is unsigned, CORS-open and answers the workspace document first and the bundle's
 * own `site.json` second. Neither read costs an unclaimed browser anything: both need an app id.
 *
 * ── THE WORKSPACE FILE IS WRITTEN TOO ──────────────────────────────────────────────────────────
 *
 * Where there is an agent booted, the same document is written to `workspace/public/site.json`. That
 * is the ruling read literally, and it is what keeps the other writer of the bundle honest:
 * `publishPublicBundle` rebuilds it from that folder, so the settings survive the next publish of
 * the knowledge instead of being quietly dropped by it. It is BEST EFFORT and never the thing that
 * fails a save.
 */
import { computed, ref } from "vue";
import type { SiteConfig } from "../../embed/src/site-config.js";
import { siteFileText } from "../../embed/src/panel/setup-model.js";
import { fetchWorkspaceSiteConfig, putWorkspaceSiteConfig } from "../lib/site-api.js";
import { OverblastApiError } from "../lib/overblast-api.js";
import { relayOrigin } from "../mac/config.js";
import {
  WORKSPACE_SITE_CONFIG_PATH,
  readPublishedSiteConfig,
  saveSiteConfig,
  type BundleDoor,
} from "../registry/site-settings.js";
import { agent } from "./agent.js";
import { activateWorkspaceId } from "./activate-brain.js";
import { overblastSessionJwt } from "./overblast-account.js";
import { agentRef, isClaimed, registryApp, registryClient } from "./registry.js";
import { managedBy, workspaceSettingsUrl } from "./site-managed.js";

const saving = ref(false);
const savedAt = ref<string | null>(null);
const failure = ref<string | null>(null);
const live = ref<unknown | null>(null);
const asked = ref(false);
/** Which document the live read answered: `workspace`, `bundle`, or null (none, or not read yet). */
const source = ref<string | null>(null);

export const siteSettingsSaving = computed(() => saving.value);
/** When this browser last saved the settings. The "Saved to your workspace" line hangs off it. */
export const siteSettingsSavedAt = computed(() => savedAt.value);
export const siteSettingsError = computed(() => failure.value);
/** The document in force, unvalidated. The form re-types it before it reads a field. */
export const siteSettingsLive = computed(() => live.value);
export const siteSettingsAsked = computed(() => asked.value);

/**
 * IS THIS WEBSITE CHAT CONTROLLED BY ITS WORKSPACE?
 *
 * Yes when the live read says a WORKSPACE document is in force (`source: "workspace"`), or when the
 * document carries `ownerKind: "workspace"` (a workspace-owned app, §OB9). Then the workspace's own
 * Settings (the console's Website chat tab) are the one place its face, launcher, position, special
 * tools and the rest are changed, and every Mini screen for those fields is a read-only summary with a
 * link there (`landing/InstallSetup.vue`). Otherwise the Mini sets them up as it always did.
 *
 * The worker's answer, never a guess from a connected workspace: a workspace that is connected but has
 * never saved a document leaves the Mini in charge, which is the rule the embed's gear follows too.
 */
export const siteSettingsManaged = computed(() => siteSettingsRoad.value !== "none" && managedBy(source.value, live.value));

export { managedBy, workspaceSettingsUrl };

/** Which door a save would go through, or none. See the module header. */
export type SiteSettingsRoad = "workspace" | "owner" | "none";

export const siteSettingsRoad = computed<SiteSettingsRoad>(() => {
  if (activateWorkspaceId.value && appId()) return "workspace";
  if (isClaimed.value && agentRef.value) return "owner";
  return "none";
});

/** Whether this browser can save at all. The button in the install journey hangs off exactly this. */
export const canSaveSiteSettings = computed(() => siteSettingsRoad.value !== "none");

/** The app this browser knows it owns, or null before anything has been claimed or learned. */
function appId(): string | null {
  return registryApp.value?.appId ?? null;
}

/**
 * THE SIGNED DOOR, or null when there is nothing to sign with.
 *
 * Null on two counts: no claimed app (the link has not been claimed in this browser) and no client
 * (no app id at all). The component says which; this only answers whether there is a door.
 */
export function siteSettingsDoor(): BundleDoor | null {
  const api = registryClient();
  if (!api || !isClaimed.value) return null;
  return {
    async read() {
      const result = await api.getPublicBundle();
      return result.ok ? { ok: true as const, bytes: result.value } : { ok: false as const, message: result.message };
    },
    async write(bytes, contentType) {
      const result = await api.putPublicBundle(bytes, contentType);
      return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
    },
  };
}

/**
 * What the website is serving today, read once per screen.
 *
 * A refusal leaves `live` exactly as it was and says nothing: this runs on open, nobody asked for
 * it, and a red line over a form somebody is about to fill in is noise they cannot act on. `asked`
 * is what lets the form tell "not read yet" from "read, and there is nothing saved".
 */
export async function loadLiveSiteSettings(): Promise<unknown | null> {
  const document = await readLive();
  asked.value = true;
  if (document !== null) live.value = document;
  return document;
}

async function readLive(): Promise<unknown | null> {
  const cid = activateWorkspaceId.value;
  const app = appId();
  if (cid && app) {
    try {
      const body = (await fetchWorkspaceSiteConfig(relayOrigin(), await overblastSessionJwt(), cid, app)) as {
        config?: unknown;
        source?: unknown;
      } | null;
      const document = body && typeof body === "object" ? (body.config ?? null) : null;
      if (document && typeof document === "object") {
        source.value = typeof body?.source === "string" ? body.source : null;
        return document;
      }
    } catch {
      // The public door below answers the same question without a credential, so a workspace read
      // that failed is not the end of the question.
    }
  }
  const api = registryClient();
  if (api) {
    const result = await api.getSiteConfig();
    if (result.ok && result.value) {
      source.value = result.value.source || null;
      return result.value.config;
    }
  }
  // The last resort is the bundle this browser can read anyway, which is where an owner-signed save
  // put the document before the workspace route existed.
  const door = siteSettingsDoor();
  const published = door ? await readPublishedSiteConfig(door) : null;
  if (published !== null) source.value = "bundle";
  return published;
}

/**
 * Save the settings through whichever door is open, keeping what is already published.
 *
 * The worker's own sentence is kept verbatim on a refusal, for the reason every refusal in this app
 * is: only the host knows whether the clock is stale, the app unlinked or the bundle too big, and a
 * house phrase in its place throws away the only accurate thing on the screen.
 */
export async function saveSiteSettings(config: SiteConfig): Promise<boolean> {
  const road = siteSettingsRoad.value;
  if (road === "none") return false;
  // Managed in the workspace: the Mini writes none of these fields any more, from any screen.
  if (siteSettingsManaged.value) return false;
  saving.value = true;
  failure.value = null;
  try {
    const saved = road === "workspace" ? await saveThroughWorkspace(config) : await saveThroughBundle(config);
    if (!saved) return false;
    live.value = config;
    savedAt.value = new Date().toISOString();
    await writeWorkspaceCopy(config);
    return true;
  } finally {
    saving.value = false;
  }
}

/** `PUT /v1/w/site-config`, falling back to the signed bundle where this browser can sign. */
async function saveThroughWorkspace(config: SiteConfig): Promise<boolean> {
  const cid = activateWorkspaceId.value;
  const app = appId();
  if (!cid || !app) return false;
  try {
    await putWorkspaceSiteConfig(relayOrigin(), await overblastSessionJwt(), cid, app, config);
    // A workspace document exists from now on, so the workspace is where these are edited.
    source.value = "workspace";
    return true;
  } catch (err) {
    const message = err instanceof OverblastApiError ? err.message : String(err);
    // A host that has no such route yet is the case this fallback exists for (see the header). A
    // refusal the owner CAN do something about (not the owner of this app, no such workspace) is
    // still shown, because the bundle save below either works or says so in its turn.
    if (siteSettingsDoor()) return saveThroughBundle(config);
    failure.value = message;
    return false;
  }
}

async function saveThroughBundle(config: SiteConfig): Promise<boolean> {
  const door = siteSettingsDoor();
  const ref = agentRef.value;
  if (!door || !ref) return false;
  const outcome = await saveSiteConfig(door, config, { ref });
  if (!outcome.ok) {
    failure.value = outcome.message;
    return false;
  }
  return true;
}

/** The same document, in the agent's own folder. Best effort, and never the reason a save failed. */
async function writeWorkspaceCopy(config: SiteConfig): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  try {
    await owned.fs.mkdir(WORKSPACE_SITE_CONFIG_PATH.slice(0, WORKSPACE_SITE_CONFIG_PATH.lastIndexOf("/")));
    await owned.fs.writeFile(WORKSPACE_SITE_CONFIG_PATH, siteFileText(config));
  } catch {
    /* the saved document is the one that matters; see the module header */
  }
}

/** Test seam: the module as a browser that has never opened the install journey. */
export function resetSiteSettings(): void {
  saving.value = false;
  savedAt.value = null;
  failure.value = null;
  live.value = null;
  asked.value = false;
  source.value = null;
}
