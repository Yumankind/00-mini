<script setup lang="ts">
/**
 * The preview pane — a workspace page, rendered, and now navigable.
 *
 * TWO ROADS, AND WHY THERE ARE TWO.
 *
 * **Live** (when this build has a preview host). The pane frames
 * `apps/infinite-preview-site` — a Worker whose entire purpose is to BE A DIFFERENT ORIGIN — with
 * `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"`. That flag pair is forbidden
 * everywhere else in this app and is right here for exactly one reason: "same origin" means the same
 * as the FRAME'S origin, which is the preview host's, not ours. The frame therefore keeps an identity
 * (so it may register a service worker and be served by one — an opaque frame is never served, which
 * is the measured finding this whole feature exists to answer) and that identity has none of the
 * person's storage behind it. The app posts the folder of the page being previewed; the host's worker
 * serves it back with links, assets, `fetch`, forms and virtual ports all working, and every HTML page
 * it serves carries the inspector.
 *
 * WHAT THE LIVE ROAD POSTS. The page's own folder, when the page HAS one of its own. A page at the
 * top of the workspace does not: its folder is `docs/`, `uploads/`, every project and the agent's
 * memory, which is both far more than the page needs and far more than anyone means to send to
 * another origin by clicking Preview. Such a page is posted BY REFERENCE instead: itself, plus the
 * local files it names, and nothing else (`buildPageSet`). A folder too big for the caps takes the
 * same road rather than losing the live preview altogether, and the pane says which it did.
 *
 * **Snapshot** (the fallback, and what the pane did before). The page and its assets are inlined into
 * one document and handed to an opaque `srcdoc` frame. Links do not navigate and `fetch` has no origin
 * to reach — the pane says so — but it needs nothing deployed, so it is what a build with no
 * `VITE_PREVIEW_ORIGIN` gets, and what a preview host that fails to answer falls back to.
 *
 * THE INSPECTOR IS ON BOTH ROADS. An opaque frame cannot read this app, but it can still
 * `postMessage` its parent, so the snapshot document gets the same picker script inlined
 * (`withInspector` in `lib/pick.ts`) with this app's origin stamped in a meta — because an opaque
 * frame's own `location.origin` is the string `"null"` and it would otherwise have to post to `"*"`.
 * Clicking an element in either road puts a chip in the composer.
 *
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { AgentEvent } from "@00/agent-runtime";
import TablerIcon from "./TablerIcon.vue";
import { buildPortPreview, buildPreview, type PreviewBuild } from "../power/preview.js";
import {
  PREVIEW_SANDBOX,
  buildFileSet,
  buildPageSet,
  createPreviewHost,
  fileOf,
  folderOf,
  isWholeWorkspace,
  lookAtFolder,
  lookAtPage,
  missingOn,
  reReadFile,
  type FileSetResult,
  type PreviewHost,
} from "../power/preview-host.js";
import { createPreviewWatch, type Apply, type Change } from "../power/preview-watch.js";
import { FILES_ROOT } from "../power/virtual-ports.js";
import { isPreviewablePath } from "../lib/files-tree.js";
import {
  MSG_INSPECT,
  PREVIEW_NOT_CONFIGURED_LINE,
  PREVIEW_PROTOCOL,
  isPickMessage,
  newSiteId,
  previewOrigin,
  withInspector,
} from "../lib/pick.js";
import { agent } from "../state/agent.js";
import { selectedPath } from "../state/files.js";
import { ensurePortRuntime, livePorts, stopPort, urlForPort } from "../state/ports.js";
import { send } from "../state/conversation.js";
import {
  clearSelection,
  inspecting,
  liveAvailable,
  previewAddress,
  previewHost as hostState,
  previewNote,
  previewServed,
  selection,
  selectionChip,
  setAddress,
  setHostState,
  setSelection,
  setServed,
  toggleInspecting,
} from "../state/preview.js";

const build = ref<PreviewBuild | null>(null);
const error = ref<string | null>(null);
const loading = ref(false);
/** True only while the live road is reading and posting, so the in-flight line says which road it is. */
const posting = ref(false);
const path = computed(() => (selectedPath.value && isPreviewablePath(selectedPath.value) ? selectedPath.value : null));
/** Which port this pane is showing, or `null` for "show the selected file". */
const openPort = ref<number | null>(null);
const workerServing = ref(true);
const noteLines = ref<string[]>([]);

// ── The live road ────────────────────────────────────────────────────────────────────────────────

const origin = previewOrigin();
const liveFrame = ref<HTMLIFrameElement | null>(null);
const snapshotFrame = ref<HTMLIFrameElement | null>(null);
const siteId = ref(newSiteId());
let host: PreviewHost | null = null;
/** What refreshes the page on screen, on every road. See "Keeping the live copy in step". */
const watching = createPreviewWatch();
/** The caps are about what is POSTED to the host; a port and a snapshot post nothing. */
const NO_CAPS = { maxBytes: Infinity, maxFiles: Infinity };

/**
 * Whether the LIVE ROAD IS OPEN: this build has a host and the handshake did not fail. It is not the
 * same question as "is the live frame the thing to look at": see `live` below. `render()` asks this
 * one, so a page that fell back to the snapshot once can still be posted live on the next attempt.
 */
const hostUsable = computed(() => liveAvailable.value && hostState.value !== "failed");

/**
 * WHETHER THE LIVE FRAME IS THE THING TO LOOK AT, which is true only once something has been posted
 * to it. An empty host frame shows the host's own words ("Ready, waiting for the app to post a
 * folder."), and for a while that sentence was what a person got whenever a post was refused, threw,
 * or was still in flight: the app's snapshot, its error line and its notes were all behind
 * `v-if="!live"` and so were never drawn. The frame the person sees now follows what was actually
 * served, and everything the app has to say is shown whenever it is not.
 */
const live = computed(() => hostUsable.value && previewServed.value);

const hostSrc = computed(() => (origin ? `${origin}/#o=${encodeURIComponent(location.origin)}` : ""));

// ── Painting ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The one entry point both roads share: show what is selected, whichever way this build can.
 *
 * A port is a NAVIGATION on the live road (the host's worker forwards `/p/<id>/<port>/…` back into
 * this tab's `handleVirtualRequest`, so the served page keeps its own links and requests) and a
 * fetch-and-inline on the snapshot road.
 */
async function render(): Promise<void> {
  const owned = agent.value;
  const target = path.value;
  const port = openPort.value;
  error.value = null;
  noteLines.value = [];
  watching.stop();
  // Nothing is on the live frame until this run puts it there. Every road out of here either posts
  // and says so, or leaves the frame hidden and lets the app's own words through.
  setServed(false);
  if (port === null && (!owned || !target)) {
    build.value = null;
    return;
  }
  if (hostUsable.value && host && hostState.value === "live") {
    try {
      if (port !== null) {
        setAddress(host.portUrl(siteId.value, port));
        host.navigate(host.portUrl(siteId.value, port));
        setServed(true);
        void followPort(port, () => {
          if (previewAddress.value) host?.navigate(previewAddress.value);
        });
        return;
      }
      loading.value = true;
      posting.value = true;
      const root = folderOf(target!);
      const notes: string[] = [];
      /**
       * WHICH SET GOES OVER. A page in its own folder posts the FOLDER, which is the whole point of
       * the live road: the site's other pages, its assets and its links all work. A page sitting at
       * the top of the workspace has no folder of its own: its "folder" is everything the person
       * owns, so it posts ITSELF AND WHAT IT NAMES instead. A folder that is refused by the caps
       * takes the same second road rather than dropping to the snapshot, because one page served
       * live beats a whole folder not served at all.
       */
      let byReference = isWholeWorkspace(root);
      let set: FileSetResult = byReference
        ? await buildPageSet(owned!.fs, target!)
        : await buildFileSet(owned!.fs, root, { entry: fileOf(target!) });
      if (!byReference && set.plan.refusal) {
        notes.push(set.plan.refusal);
        byReference = true;
        set = await buildPageSet(owned!.fs, target!);
      }
      if (byReference && !set.plan.refusal) {
        notes.push(`Serving ${fileOf(target!)} and the files it names, not the whole folder.`);
      }
      if (set.plan.refusal) {
        // Too big to post is not a reason to show nothing: the snapshot road still works, and the
        // pane says which limit was hit rather than leaving a blank frame.
        noteLines.value = [...notes, set.plan.refusal];
        await renderSnapshot();
        return;
      }
      const leftOut = set.plan.skipped.slice(0, 6).map((s) => s.path);
      const notesWith = (missing: string[]): string[] => [
        ...notes,
        ...(missing.length ? [`Not found: ${missing.slice(0, 6).join(", ")}.`] : []),
        ...(leftOut.length ? [`Left out: ${leftOut.join(", ")}.`] : []),
      ];
      watching.follow(
        set.seen,
        () => (byReference ? lookAtPage(owned!.fs, target!) : lookAtFolder(owned!.fs, root)),
        async (changes, isCurrent) => {
          await postChanges(root, changes, isCurrent);
          if (!changes || !byReference) return;
          // The page may name other files now, and a file it lacked may have arrived.
          const missing = await missingOn(owned!.fs, target!);
          if (isCurrent()) noteLines.value = notesWith(missing);
        },
      );
      host.send(set.files, siteId.value, set.entry);
      setAddress(host.siteUrl(siteId.value, set.entry));
      setServed(true);
      noteLines.value = notesWith(set.missing);
      build.value = null;
      return;
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
      setServed(false);
      return;
    } finally {
      loading.value = false;
      posting.value = false;
    }
  }
  await renderSnapshot();
}

/**
 * `again` makes it a refresh of the page already on screen: that page stays up until the new one is
 * ready, and the new one is dropped if the person has moved on by then.
 */
async function renderSnapshot(again?: () => boolean): Promise<void> {
  const owned = agent.value;
  const target = path.value;
  const port = openPort.value;
  if (!again) {
    build.value = null;
    loading.value = true;
  }
  posting.value = false;
  try {
    // Listed before it is built, so a write that lands in between is a change and not a miss.
    const seen = !again && port === null ? await lookAtPage(owned!.fs, target!, NO_CAPS) : null;
    const made = port === null ? await buildPreview(owned!.fs, target!) : await buildPortPreview(port);
    if (again && !again()) return;
    error.value = null;
    // The picker goes in here rather than in `power/preview.ts` because it is a property of the PANE
    // — a document opened in a new tab has no parent to tell, and inlining a listener into it would
    // be a script the person did not ask for in a page they are about to look at on its own.
    build.value = {
      ...made,
      html: withInspector(made.html, { target: location.origin, source: port === null ? target : null }),
    };
    setAddress(port === null ? target : `/~/${port}/`);
    if (again) return;
    if (seen) watching.follow(seen, () => lookAtPage(owned!.fs, target!, NO_CAPS), (_changes, isCurrent) => renderSnapshot(isCurrent));
    else if (port !== null) void followPort(port, (_changes, isCurrent) => renderSnapshot(isCurrent));
  } catch (err) {
    if (again && !again()) return;
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (!again) loading.value = false;
  }
}

watch(path, () => {
  if (path.value) openPort.value = null;
  void render();
}, { immediate: true });

// ── The host's lifecycle ─────────────────────────────────────────────────────────────────────────

function attachHost(): void {
  const frame = liveFrame.value;
  if (!frame || !origin || host) return;
  setHostState("connecting");
  host = createPreviewHost(
    frame,
    origin,
    {
      onPick: (pick) => {
        setSelection(pick);
        if (pick.url) setAddress(pick.url);
      },
      onClear: () => clearSelection(),
      onNav: (nav) => setAddress(nav.url),
      onError: (message) => {
        setHostState("failed", `${message} — showing a snapshot instead.`);
        void render();
      },
    },
  );
  void host
    .ready()
    .then(() => {
      setHostState("live");
      host?.setInspect(inspecting.value);
      void render();
    })
    .catch((err: Error) => {
      // A host that never answered — or one that said out loud that it could not start — is a host
      // that is not there. Say which, and paint the snapshot. (`onError` above has usuallysaid it
      // first; setting the same state twice is cheaper than a race over which of the two wins.)
      if (hostState.value !== "failed") setHostState("failed", `${err.message} — showing a snapshot instead.`);
      void render();
    });
}

onMounted(() => {
  workerServing.value = ensurePortRuntime();
  if (liveAvailable.value) attachHost();
  else setHostState("off", PREVIEW_NOT_CONFIGURED_LINE);
  window.addEventListener("message", onSnapshotMessage);
  detachFiles = agent.value?.runtime.on(onFileChanged) ?? null;
});

onBeforeUnmount(() => {
  window.removeEventListener("message", onSnapshotMessage);
  detachFiles?.();
  detachFiles = null;
  watching.stop();
  host?.destroy();
  host = null;
});

// ── The snapshot road's picks ────────────────────────────────────────────────────────────────────

/**
 * The snapshot frame is OPAQUE, so its messages arrive with `event.origin === "null"` and there is
 * nothing to compare an origin against. Identity of the source window is the check that means
 * something here: only the frame this component created can be `snapshotFrame.contentWindow`.
 */
function onSnapshotMessage(event: MessageEvent): void {
  const frame = snapshotFrame.value;
  if (!frame || event.source !== frame.contentWindow) return;
  const data = event.data as { kind?: string } | null;
  if (!data) return;
  if (isPickMessage(data)) {
    setSelection(data);
    return;
  }
  if (data.kind === "00-pick-clear") clearSelection();
}

/** Snapshot mode has no host to relay through: the frame is told directly. */
function pushInspect(on: boolean): void {
  host?.setInspect(on);
  snapshotFrame.value?.contentWindow?.postMessage({ kind: MSG_INSPECT, v: PREVIEW_PROTOCOL, on }, "*");
}

function onInspectClick(): void {
  pushInspect(toggleInspecting());
}

// ── Keeping the live copy in step ────────────────────────────────────────────────────────────────

let detachFiles: (() => void) | null = null;

/**
 * The agent changed something; the page on screen follows (`power/preview-watch.ts` decides what, if
 * anything, changed). Its file tools name the path. Its shell only says that a command ended, and a
 * command writes files as often as a tool does.
 */
function onFileChanged(event: AgentEvent): void {
  if (event.type === "file_changed") watching.touch(event.path);
  else if (event.type === "command_completed") watching.touch();
}

/**
 * Only the files that changed go over, not the folder: a re-post of twenty megabytes on every `edit`
 * is a stutter the person would blame on the page. The host reloads its frame once for the lot.
 *
 * Everything is READ first and then sent in one go, after asking whether this is still the page on
 * the host. The host files an update under whatever it is showing, so an `index.html` that arrived
 * late would land on top of the next page's own.
 */
async function postChanges(root: string, changes: Change[] | null, isCurrent: () => boolean): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  if (!changes) {
    // Grown past the caps: the full paint knows what to do about that, and says so.
    await render();
    return;
  }
  const files = await Promise.all(changes.map((change) => reReadFile(owned.fs, root, change.path)));
  if (!isCurrent()) return;
  for (const file of files) if (file) host?.update(file);
}

/**
 * A folder on a virtual port (`serve`) is files too, so it is followed like one. A SCRIPT on a port is
 * not: what it answers is its own business, and reloading it for every write would throw away the
 * state of the page the person is trying out.
 */
async function followPort(port: number, apply: Apply): Promise<void> {
  const owned = agent.value;
  const entry = livePorts.value.find((live) => live.port === port);
  if (!owned || entry?.kind !== "folder") return;
  const root = entry.label === "/" ? FILES_ROOT : `${FILES_ROOT}${entry.label}`;
  const look = () => lookAtFolder(owned.fs, root, NO_CAPS);
  // A folder too big to walk is served all the same; it is only not followed.
  const seen = await look().catch(() => null);
  if (seen && openPort.value === port) watching.follow(seen, look, apply);
}

// ── The ports half ────────────────────────────────────────────────────────────────────────────────

watch(livePorts, (list) => {
  if (openPort.value !== null && !list.some((entry) => entry.port === openPort.value)) {
    openPort.value = null;
    void render();
  }
});

function show(port: number): void {
  openPort.value = port;
  void render();
}

function openPortInTab(port: number): void {
  window.open(urlForPort(port), "_blank", "noopener,noreferrer");
}

/**
 * "Open in a new tab" is a Blob URL, revoked on the next click rather than immediately: a revoked
 * URL that the new tab has not yet fetched opens as a blank page, which looks like a broken button.
 */
let lastUrl: string | null = null;
function openInTab(): void {
  if (live.value && previewAddress.value?.startsWith("http")) {
    window.open(previewAddress.value, "_blank", "noopener,noreferrer");
    return;
  }
  if (!build.value) return;
  if (lastUrl) URL.revokeObjectURL(lastUrl);
  lastUrl = URL.createObjectURL(new Blob([build.value.html], { type: "text/html" }));
  window.open(lastUrl, "_blank", "noopener,noreferrer");
}

/** The pick, straight to the agent, with no words: "this one" is a whole message. */
async function sendSelection(): Promise<void> {
  await send("");
}
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="flex items-center gap-2 px-3 h-11 border-b border-[var(--color-line)] shrink-0">
      <TablerIcon name="world" :size="14" class="text-[var(--color-ink-faint)] shrink-0" />
      <span class="text-[11.5px] font-mono truncate text-[var(--color-ink-dim)]" :title="previewAddress ?? ''">
        {{ previewAddress ?? (openPort === null ? path ?? "no page selected" : `/~/${openPort}/`) }}
      </span>
      <div class="ml-auto flex items-center gap-1 shrink-0">
        <button
          v-for="entry in livePorts"
          :key="entry.port"
          type="button"
          class="ia-btn ia-btn-ghost h-7 px-2 text-[11px] font-mono gap-1"
          :class="openPort === entry.port ? 'text-[var(--color-phosphor)]' : ''"
          :title="`${entry.kind === 'folder' ? 'Serving' : 'Listening'}: ${entry.label}`"
          @click="show(entry.port)"
        >
          <TablerIcon name="server-2" :size="11" />
          :{{ entry.port }}
        </button>
        <button
          type="button"
          class="ia-btn ia-btn-ghost h-7 px-2 text-[11px] gap-1"
          :class="inspecting ? 'ia-btn-on text-[var(--color-cyan)]' : ''"
          title="Inspect — click an element in the page to send it to your agent (Alt+click works either way)"
          @click="onInspectClick()"
        >
          <TablerIcon name="tools" :size="11" />
          Inspect
        </button>
        <button
          v-if="openPort !== null"
          type="button"
          class="ia-btn ia-btn-ghost w-7 h-7"
          title="Stop this port"
          @click="stopPort(openPort)"
        >
          <TablerIcon name="player-stop" :size="13" />
        </button>
        <button
          type="button"
          class="ia-btn ia-btn-ghost w-7 h-7"
          title="Reload"
          :disabled="openPort === null && !path"
          @click="render()"
        >
          <TablerIcon name="refresh" :size="13" />
        </button>
        <button
          type="button"
          class="ia-btn ia-btn-ghost w-7 h-7"
          :title="
            live
              ? 'Open in a new tab — on the preview origin, which holds nothing but this folder'
              : 'Open in a new tab — a tab has no sandbox, so this page runs on this origin'
          "
          :disabled="!live && openPort === null && !build"
          @click="openPort !== null && !live ? openPortInTab(openPort) : openInTab()"
        >
          <TablerIcon name="external-link" :size="13" />
        </button>
      </div>
    </div>

    <!-- The pick, and the shortest road from it to the agent. The composer carries the same chip; this
         one is here because the person's eyes are on the page when they make the pick. -->
    <div
      v-if="selectionChip"
      class="flex items-center gap-2 px-3 py-1.5 border-b border-[var(--color-line)] text-[11px] text-[var(--color-cyan)] shrink-0"
    >
      <span class="truncate font-mono">{{ selectionChip }}</span>
      <div class="ml-auto flex items-center gap-1 shrink-0">
        <button type="button" class="ia-btn h-6 px-2 text-[10px]" @click="sendSelection()">Send to agent</button>
        <button type="button" class="ia-btn w-6 h-6 flex items-center justify-center" title="Clear" @click="clearSelection()">
          <TablerIcon name="x" :size="11" />
        </button>
      </div>
    </div>

    <p
      v-if="!live && previewNote"
      class="px-3 py-1.5 text-[10px] text-[var(--color-amber)] border-b border-[var(--color-line)]"
    >
      {{ previewNote }}
    </p>

    <p
      v-if="!live && openPort !== null && !workerServing"
      class="px-3 py-1.5 text-[10px] text-[var(--color-red)] border-b border-[var(--color-line)]"
    >
      This browser has no service worker here, so <span class="font-mono">/~/{{ openPort }}/</span> cannot be
      served. The port is registered; open the app over https (or localhost) to reach it.
    </p>

    <p
      v-if="!live && openPort !== null"
      class="px-3 py-1.5 text-[10px] text-[var(--color-ink-dim)] border-b border-[var(--color-line)]"
    >
      A snapshot of <span class="font-mono">/~/{{ openPort }}/</span>, fetched and inlined: a served page cannot
      have its own origin inside this app, so links and live requests do not work here. Open it in a tab for the
      real thing — that page runs on this origin.
    </p>

    <p
      v-if="!live && build && (build.missing.length || build.external.length)"
      class="px-3 py-1.5 text-[10px] text-[var(--color-ink-dim)] border-b border-[var(--color-line)]"
    >
      <template v-if="build.missing.length">Not found: {{ build.missing.join(", ") }}. </template>
      <template v-if="build.external.length">
        Left as written (this preview inlines only what it can reach): {{ build.external.join(", ") }}.
      </template>
    </p>

    <p
      v-for="line in noteLines"
      :key="line"
      class="px-3 py-1.5 text-[10px] text-[var(--color-ink-dim)] border-b border-[var(--color-line)]"
    >
      {{ line }}
    </p>

    <div class="flex-1 min-h-0 relative">
      <!-- The live host. Kept MOUNTED once it is up, even while a build is in flight: re-creating the
           frame would tear down its service worker registration and its cache with it. -->
      <iframe
        v-if="liveAvailable && hostSrc"
        v-show="live"
        ref="liveFrame"
        :src="hostSrc"
        :sandbox="PREVIEW_SANDBOX"
        title="Preview"
        class="w-full h-full border-0 bg-white"
      />
      <!-- Everything the APP has to say, shown whenever the live frame is not what to look at. The
           host's frame stays mounted behind this and hidden: its own "waiting for a folder" line is
           the host talking to itself, never an answer to the person. -->
      <template v-if="!live">
        <p v-if="loading" class="text-[12px] text-[var(--color-ink-dim)] p-4 ia-pulse">
          {{ posting ? "Posting the folder…" : "Reading the page…" }}
        </p>
        <p v-else-if="!path && openPort === null" class="text-[12px] text-[var(--color-ink-dim)] p-4">
          Pick an <span class="font-mono">.html</span> file in the tree to see it rendered.
        </p>
        <p v-else-if="error" class="text-[12px] text-[var(--color-red)] p-4">{{ error }}</p>
        <iframe
          v-else-if="build"
          ref="snapshotFrame"
          :srcdoc="build.html"
          sandbox="allow-scripts"
          title="Preview"
          class="w-full h-full border-0 bg-white"
        />
      </template>
    </div>
  </div>
</template>
