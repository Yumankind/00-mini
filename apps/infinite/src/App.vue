<script setup lang="ts">
/**
 * 00 MINI — the full app: sidebar, thread, workspace.
 *
 * ONE LAYOUT, THREE WIDTHS. The same app is the mobile browser's, so there is no phone build and no
 * desktop build. The sidebar is a 260 px column on a desk, an icon rail when a person wants the
 * width back, and a drawer under 640 px; the workspace is a right-hand column on a desk and the
 * whole screen on a phone. Anything that needed two components to say would drift into two products.
 *
 * THIS COMPONENT DOES NOT OWN THE ROUTE. It is mounted for `/app` by the root component, and the
 * panes it shows are its own state — the landing page and the floating widget are another surface of
 * the same PWA (`lib/nav.ts`), not another page load.
 *
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ActivateBrainModal from "./components/ActivateBrainModal.vue";
import ApprovalsModal from "./components/ApprovalsModal.vue";
import BootScreen from "./components/BootScreen.vue";
import BrainBanner from "./components/BrainBanner.vue";
import ClaimPane from "./components/ClaimPane.vue";
import CommsInboxPane from "./components/CommsInboxPane.vue";
import CommandPalette from "./components/CommandPalette.vue";
import InstallNag from "./components/InstallNag.vue";
import MovedReceipt from "./components/MovedReceipt.vue";
import OfflineBanner from "./components/OfflineBanner.vue";
import AgentFace from "./components/AgentFace.vue";
import SettingsPane, { type SettingsTab } from "./components/SettingsPane.vue";
import Sidebar from "./components/Sidebar.vue";
import TablerIcon from "./components/TablerIcon.vue";
import TasksPane from "./components/TasksPane.vue";
import ThreadPane from "./components/ThreadPane.vue";
import VaultGate from "./components/VaultGate.vue";
import VaultModal from "./components/VaultModal.vue";
import ErrorsPane from "./components/ErrorsPane.vue";
import StatsPane from "./components/StatsPane.vue";
import VisitorTimeline from "./components/VisitorTimeline.vue";
import SponsoredToast from "./components/SponsoredToast.vue";
import WebsiteToast from "./components/WebsiteToast.vue";
import WorkspacePanel from "./components/WorkspacePanel.vue";
import { useT } from "./i18n/vue.js";
import { listenForOverblastReturns, refreshFacts, resumeOverblastConnect } from "./state/activate-brain.js";
import { startWorkspaceLive } from "./state/workspace-stream.js";
import { resumeSponsoredConnect } from "./state/sponsored.js";
import { APP_PATH, INBOX_PATH, STATS_PATH, currentUrl, goTo, isInboxUrl, isStatsUrl } from "./mini/nav.js";
import { agent, boot, profile, ready } from "./state/agent.js";
import { refuseAll } from "./state/approvals.js";
import { busy, listen } from "./state/conversation.js";
import { destination, setDestination, threadRequests } from "./state/destination.js";
import { refreshFiles, watchFileChanges } from "./state/files.js";
import { startInstallWatch, startTheme } from "./state/install.js";
import { loadBannerDismissals } from "./state/brain-banner.js";
import {
  centrePane,
  openWorkspace,
  powerPane,
  setPower,
  sidebarRail,
  startLayout,
  toggleWorkspace,
  viewportWidth,
  workspaceOpen,
} from "./state/layout.js";
import { brainCardWanted } from "./state/connections.js";
import { clearReceiveWanted, loadMoveReceipt, movedAway, receiveRequested } from "./state/move.js";
import { startCompanionWatch } from "./state/companion.js";
import { startOffline } from "./state/offline.js";
import { claimRequestFromQuery, startInboxWatch, startPresence, type ClaimRequest } from "./state/registry.js";
import { refreshTasks, watchTaskChanges } from "./state/tasks.js";
import { startSitesWatch } from "./state/sites.js";
import { noteInteraction, primeNotifications, setConversationOpener } from "./state/notifications.js";
import {
  closeWebsiteConversation,
  openWebsiteConversation,
  startWebsiteWatch,
  websiteDevice,
} from "./state/website-thread.js";
import { needsUnlock, resumeUnlocked, startVaultClock, touchVault } from "./state/vault.js";
import { installCommsTools } from "./runtime/comms-bridge.js";
import { installMacRunTool } from "./runtime/mac-run.js";
import { installPublicKnowledgeTools } from "./runtime/public-knowledge-bridge.js";
import { installCloudSessionTools } from "./runtime/cloud-sessions-bridge.js";
import { installArtifactTools } from "./runtime/artifacts-bridge.js";
import { installMediaTools } from "./runtime/media-bridge.js";
import { loadCloudRuns } from "./state/cloud-sessions.js";
import { markTourSeen, shouldOpenTour, stripTour, tourRequested, tourSeen } from "./tour/tour.js";

/**
 * THE TOUR IS LAZY, and that is a payload decision rather than a loading one. It carries five of the
 * landing's scene components (and, through one of them, the QR encoder), which is a few kilobytes
 * nobody who never arrives from the landing should download with the app shell.
 */
const TourModal = defineAsyncComponent(() => import("./tour/TourModal.vue"));

/**
 * Two screens: the conversation, and Settings — which holds Appearance, Connections, the vault,
 * move & backup and the website as TABS. Everything that used to be its own destination is a
 * tab now, and every road that led there (the palette, a claim link, a scanned QR, a card's button)
 * lands on the right tab through `openSettings`.
 */
/**
 * TASKS IS A PANE OF ITS OWN, not a tab behind Settings (2026-09-12).
 *
 * Every other door became a Settings tab in the round above, and this one deliberately did not: a task
 * is WORK, looked at beside the agent that is doing it, and the two things that reach it — the sidebar's
 * counters and a visitor's task card — are both about something a person is in the middle of. Settings
 * is where a thing is CONFIGURED, and a list you work through is not configuration.
 */
/**
 * ERRORS IS A PANE TOO, for the same reason Tasks is one: it is a list somebody
 * works THROUGH, beside the agent that is about to be asked about it, and Settings is where a thing is
 * CONFIGURED. It is reached from one site's visitor list and from nowhere else, so it has no ⌘K entry:
 * an errors pane opened with no site behind it would have a Back that went somewhere nobody had been.
 */
/**
 * THE WORKSPACE INBOX IS A PANE WITH A URL, which no other pane here has.
 *
 * `/inbox` is one of the app's own addresses (`mini/nav.ts`) rather than a sixth screen, because the
 * credential it reads with is sealed in the vault and the agent it offers for a draft is this one,
 * booted. So the path and this pane are kept in step in both directions: opening it pushes the
 * address, leaving it puts `/app` back, and the browser's Back button moves between them.
 *
 * It is `"comms"` INTERNALLY and "Inbox" on screen, and the two words differ on purpose: `"inbox"`
 * is already taken here by the Settings tab that holds the archive of the agent's OWN website
 * visitors (`components/InboxPane.vue`). Two destinations spelled the same in one union is a bug
 * that type-checks, so the new one takes the name the wire uses and the reader never sees it.
 */
type Destination =
  | "chat"
  | "settings"
  | "appearance"
  | "inbox"
  | "vault"
  | "move"
  | "website"
  | "tasks"
  | "errors"
  | "comms"
  | "stats";

const { t } = useT();

const pane = destination;
const settingsTab = ref<SettingsTab>("connections");

/**
 * A VISITOR'S CONVERSATION IS A DESTINATION LIKE ANY OTHER.
 *
 */
async function showConversation(deviceId: string): Promise<void> {
  setDestination("chat");
  drawer.value = false;
  // Same reason as `showPane`: on a phone an open workspace has this column, so a conversation opened
  // from the drawer would land behind the file tree.
  if (phone.value) setPower(false);
  await openWebsiteConversation(deviceId);
}

/** Where a destination name lands: the chat, or Settings on a tab. */
function showPane(target: Destination): void {
  if (target === "chat") {
    setDestination("chat");
    // Leaving Settings declines whatever a link or a card asked the Move pane to open (see the note
    // over MovePanel's `onMounted`): the next visit to Move starts on its own first screen.
    clearReceiveWanted();
    return;
  }
  if (target === "tasks" || target === "errors" || target === "comms" || target === "stats") {
    setDestination(target);
    // Same reason as Settings below: on a phone an open workspace takes this column's place, so a
    // destination reached from the drawer would land behind the file tree.
    if (phone.value) setPower(false);
    return;
  }
  settingsTab.value = target === "settings" ? "connections" : target;
  setDestination("settings");
  // Settings lives in the thread column, and on a phone an open workspace takes that column's place
  // (`threadVisible`). A workspace remembered from the last visit therefore hid the receive screen
  // that a scanned QR had just opened — the person saw the file tree and nothing of the six words
  // (QA, 2026-09-11). A destination that cannot be seen is not a destination: close the panel first.
  if (phone.value) setPower(false);
}
const claimRequest = ref<ClaimRequest | null>(null);
const drawer = ref(false);
const palette = ref(false);
const teardown: (() => void)[] = [];

const tour = ref(false);
/** The thread pane, for the one thing Start does beyond closing: put the cursor in the composer. */
const thread = ref<InstanceType<typeof ThreadPane> | null>(null);

/** Closed by Escape, Skip, the backdrop or Start — all four mean "shown", so all four remember it. */
function closeTour(): void {
  tour.value = false;
  markTourSeen();
}

/**
 * Start: close the tour and put the cursor where the reader's next sentence goes.
 *
 * The app may still be booting — that is the whole point of showing the tour over it — so a focus
 * that failed is not retried into a pane that does not exist yet: it waits for `ready` ONCE. A
 * `watch` that stayed armed would steal the focus later from somebody who had moved on.
 */
function startFromTour(): void {
  closeTour();
  setDestination("chat");
  void nextTick(() => {
    if (thread.value) {
      thread.value.focus();
      return;
    }
    const stop = watch(ready, async (isReady) => {
      if (!isReady) return;
      stop();
      await nextTick();
      thread.value?.focus();
    });
  });
}

/** Under `sm` the sidebar is a drawer and the workspace takes the whole screen. */
const phone = computed(() => viewportWidth.value < 640);
/** The thread hides only when the workspace has the screen to itself — which is a phone thing. */
const threadVisible = computed(() => !(phone.value && workspaceOpen.value));
const headline = computed(() =>
  pane.value === "settings" ? t("Settings") : pane.value === "comms" ? t("Inbox") : "00 Mini",
);

const BOTTOM = computed(() => [
  { id: "chat", label: t("Chat"), icon: "message-2" },
  { id: "files", label: t("Files"), icon: "folder" },
  { id: "workspace", label: t("Workspace"), icon: "layout-columns" },
  { id: "more", label: t("More"), icon: "menu-2" },
] as const);

/** Which of the four is lit. Derived rather than stored: two truths about one screen is one too many. */
const bottomActive = computed(() => {
  if (drawer.value) return "more";
  if (workspaceOpen.value) return powerPane.value === "files" ? "files" : "workspace";
  return pane.value === "chat" ? "chat" : "more";
});

function bottom(id: (typeof BOTTOM.value)[number]["id"]): void {
  drawer.value = false;
  if (id === "more") {
    drawer.value = true;
    return;
  }
  if (id === "chat") {
    setDestination("chat");
    setPower(false);
    return;
  }
  setDestination("chat");
  if (id === "files") openWorkspace("files");
  else openWorkspace(powerPane.value === "files" ? centrePane.value : powerPane.value);
}

function onKeydown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    palette.value = !palette.value;
    return;
  }
  if (event.key === "Escape") {
    // One key, every overlay: the palette first, then the drawer. The approvals modal is deliberately
    // NOT closed by Escape — a run is blocked on its answer (see ApprovalsModal.vue).
    if (palette.value) palette.value = false;
    else if (drawer.value) drawer.value = false;
  }
}

onMounted(async () => {
  startTheme();
  // The two "not now" stamps of the brain banner, read once here rather than at import time, the
  // same rule `startInstallWatch` keeps: nothing in a state module may touch storage in node.
  loadBannerDismissals();
  // THE OVERBLAST SIGN-IN COMES HOME TO THIS TAB (2026-09-24). The console's window hands its code
  // here and closes, rather than booting a second 00 Mini that finishes the sign-in in itself
  // (`lib/connect-handoff.ts`). First thing, so a button pressed a second after the paint is heard.
  teardown.push(listenForOverblastReturns());
  void primeNotifications();
  setConversationOpener((deviceId) => void showConversation(deviceId));
  teardown.push(() => setConversationOpener(null));
  claimRequest.value = claimRequestFromQuery(location.search);
  if (claimRequest.value) {
    // STRIPPED ONCE READ, the way the Mac web UI strips `installModel` and `import-bundle`: a claim
    // nonce is single-use, so a query that survived its own answer would re-open the pane on the
    // next reload and show a refusal for a claim that had already worked.
    const clean = new URL(window.location.href);
    for (const key of ["claim", "nonce", "origin"]) clean.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", clean);
  }
  const asked = tourRequested(location.search);
  if (asked) {
    tour.value = shouldOpenTour({ requested: true, seen: tourSeen() });
    window.history.replaceState(window.history.state, "", stripTour(window.location.href));
  }
  teardown.push(
    startOffline(),
    startInstallWatch(),
    startVaultClock(),
    startLayout(),
    startPresence(),
    // The one line at the bottom of the screen when a visitor writes while the person is elsewhere,
    // and the task thread's context being dropped when the person leaves that thread.
    startWebsiteWatch(),
  );
  // Before the agent, because a moved-away agent must never flash its shell on the way to its receipt.
  await loadMoveReceipt();
  // A scanned QR (`/?receive#code=…`, state/move.ts) lands on the receive screen with the code in the
  // field: the pane opens here, the one place that decides panes, not from the store.
  if (receiveRequested.value) showPane("move");
  await boot();
  /**
   * THE INBOX TOOLS, for as long as there is an inbox (`runtime/comms-bridge.ts`).
   *
   * Here rather than in the boot because the store they read imports the agent, so the boot
   * importing the store would close a cycle through the boot of the whole app. The watcher is
   * `immediate` and lives as long as this component: a workspace connected an hour into a session
   * gives the agent its four tools on the next turn, and a sign-out takes them away again.
   */
  if (agent.value) teardown.push(installCommsTools(agent.value.runtime));
  /**
   * AND `mac_run`, for as long as a computer is connected AND holds the `terminal` grant
   * (`runtime/mac-run.ts`). Same shape as the line above and for the same reasons, after the boot,
   * `immediate`, and for the life of this component, so a grant given (or taken away) at the Mac
   * while the tab is open reaches the agent's table on the companion's next poll. Both go through
   * `runtime/extra-tools.ts`, because `setExtraTools` replaces the table and these two switches are
   * unrelated.
   */
  if (agent.value) teardown.push(installMacRunTool(agent.value.runtime));
  /**
   * AND THE PUBLIC AGENT'S KNOWLEDGE TOOLS, for as long as the
   * signed-in person may write it: the connected workspace's session token must cover
   * `auto-reply:manage` or `business-data:update`, which today only the owner's does.
   */
  if (agent.value) teardown.push(installPublicKnowledgeTools(agent.value.runtime));
  /**
   * AND CLOUD SESSIONS, dark unless the build says
   * `VITE_MINI_CLOUD_SESSIONS=on`: the two tools while a workspace is connected, and the runs this
   * browser already started, whose polling resumes here (a result lands while the tab is open).
   */
  if (agent.value) {
    teardown.push(installCloudSessionTools(agent.value.runtime));
    void loadCloudRuns();
  }
  /**
   * AND SHARING FOR REVIEW: the five
   * `artifact_*` tools while a workspace is connected AND its worker offers the feature (dark by
   * default). Never in the embed, which builds its own table (embed/src/tools/allowlist.ts).
   */
  if (agent.value) teardown.push(installArtifactTools(agent.value.runtime));
  /**
   * AND MEDIA ON THE WORKSPACE'S AI CREDITS (`runtime/media-bridge.ts`): `media_models`,
   * `image_generate` and `video_generate` while an Overblast brain is configured, on its own token.
   */
  if (agent.value) teardown.push(installMediaTools(agent.value.runtime));
  await resumeUnlocked();
  // THE WAY BACK FROM OVERBLAST. The console's
  // approval page and the credits checkout both return to this origin's `/connect/overblast`, which
  // is one of the app's own URLs (`mini/nav.ts`) rather than a screen of its own: the query is read
  // here, the modal reopens where it was, and the code is spent and stripped like a claim nonce.
  // AFTER the vault, because the session it redeems wants somewhere sealed to go.
  void resumeOverblastConnect();
  // THE ACCOUNT, READ AT BOOT (2026-09-24). Every workspace feature — comms, the public agent's
  // knowledge, cloud sessions, shared artifacts, the workspace stream — keys on the workspace the
  // activation facts hold, and nothing read them after a reload unless the person opened the modal:
  // a signed-in Mini came back with all of those tools gone. After the vault (the session is sealed
  // there); a browser with no session answers "signed out" at once and draws nothing.
  void refreshFacts().catch(() => undefined);
  // The other return page (`mini/nav.ts::SPONSORED_CONNECT_PATH`). Both are asked on every mount and
  // both answer instantly on a URL that is not theirs, so there is no order between them to get
  // wrong: whichever site sent this browser back is the one whose `code` is in the address.
  // THAT IS A RULE NOW AND NOT AN ASSUMPTION. Each resume checks the PATH before
  // it reads anything, because the two trips carry a `code` and a `state` of exactly the same shape:
  // the Overblast reader used to take the sponsored return's, open its modal over it, refuse it as a
  // sign-in this browser never started and strip the query the sponsored resume was about to read.
  void resumeSponsoredConnect();
  listen();
  // The tree must not lag behind the agent's own writes — in either shell.
  teardown.push(watchFileChanges());
  teardown.push(startCompanionWatch());
  teardown.push(startInboxWatch());
  // THE TASKS ARE READ AT MOUNT, not when the pane opens (2026-09-12). The sidebar's two counters are a
  // door's promise — "2 for you" is the reason somebody presses it — and a number that only appears once
  // you have already been to the Tasks view is a number that is never there when it is needed. The watch
  // is the same `file_changed` road the file tree rides, so the agent's own `overblast_task` writes reach
  // the counters while the person is looking at something else entirely.
  void refreshTasks();
  teardown.push(watchTaskChanges());
  teardown.push(startSitesWatch());
  // LIVE BILLING: one `/v1/stream` socket
  // on the chosen workspace while this browser is signed in, so a top-up, a plan bought or a trial
  // ended anywhere reaches the balance and the plan on screen within a second. It WATCHES the sign-in
  // and the workspace, so it starts whenever a pane's fact read chooses one, and it carries the
  // focus/visibility refresh that covers an older worker, a member session and a closed lid.
  teardown.push(startWorkspaceLive());
  // A person's activity is what the idle lock measures, and a pane click is activity.
  //
  // IT IS ALSO WHAT THE TONES MEASURE, and `noteInteraction` is a SECOND stamp rather than a read of
  // `touchVault`'s own: that one returns early while the vault is locked (`state/vault.ts`), so an
  // agent with no vault — most of them, on a first visit — would look idle for ever and hear every
  // quiet tone the moment it arrived. Idle is about the person, not about the key.
  // `/inbox` is one of the app's own addresses, so the pane it names is opened here — after the
  // vault, because the pane reads a credential that is sealed behind it and a gate shown over an
  // inbox is a gate the person answers before the inbox is worth anything.
  // `/stats` is the second of them and is read the same way, for the same reason: what it draws is
  // read with the credential behind the vault gate or under this browser's link key.
  if (isInboxUrl(currentUrl())) setDestination("comms");
  else if (isStatsUrl(currentUrl())) setDestination("stats");
  window.addEventListener("popstate", onInboxPopState);
  teardown.push(() => window.removeEventListener("popstate", onInboxPopState));
  const touch = (): void => {
    touchVault();
    noteInteraction();
  };
  window.addEventListener("pointerdown", touch, { passive: true });
  window.addEventListener("keydown", touch);
  window.addEventListener("keydown", onKeydown);
  teardown.push(() => {
    window.removeEventListener("pointerdown", touch);
    window.removeEventListener("keydown", touch);
    window.removeEventListener("keydown", onKeydown);
  });
});

onBeforeUnmount(() => {
  // Every waiter gets an answer, or a run holds a promise nobody can resolve.
  refuseAll();
  for (const stop of teardown) stop();
});

/** Which pane owns which address. The one table both directions of the sync are read from. */
const PANE_PATHS: Partial<Record<Destination, string>> = { comms: INBOX_PATH, stats: STATS_PATH };

/** Is the browser standing on an address some pane owns? */
function onOwnedPath(): boolean {
  return isInboxUrl(currentUrl()) || isStatsUrl(currentUrl());
}

watch(pane, (next) => {
  drawer.value = false;
  if (next === "settings") void refreshFiles();
  // THE TWO PANES WITH AN ADDRESS. Pushed from here rather than from `showPane` so that every road
  // into one (the sidebar, the drawer, a Back out of it) moves the URL exactly once, and so that the
  // pane a `popstate` just set does not push the address it was read from straight back.
  //
  // ONE TABLE RATHER THAN A PAIR OF IFS PER PANE (2026-09-18, when `/stats` joined `/inbox`): with
  // two of them the second branch has to know about the first, and a third would have to know about
  // both. What is actually true is simpler, and it is what this says: a pane either owns an address
  // or it does not, and the address showing must be the one the pane on screen owns.
  const owned = PANE_PATHS[next] ?? null;
  if (owned) {
    if (currentUrl() !== owned) goTo(owned);
  } else if (onOwnedPath()) {
    goTo(APP_PATH);
  }
});

/**
 * BACK AND FORWARD, between `/inbox` and the app.
 *
 * The root component listens for `popstate` to choose a SCREEN; this listens for it to choose a
 * PANE, and the two do not collide because `/inbox` is the app to `isAppUrl` and therefore never
 * changes the screen. Leaving the inbox by the Back button lands on the chat, which is where `/app`
 * means, and a Back from anywhere else is left alone.
 */
function onInboxPopState(): void {
  if (isInboxUrl(currentUrl())) setDestination("comms");
  else if (isStatsUrl(currentUrl())) setDestination("stats");
  else if (pane.value === "comms" || pane.value === "stats") setDestination("chat");
}
watch(workspaceOpen, (open) => {
  if (open) void refreshFiles();
});
/**
 * A THREAD WAS ASKED FOR — the two things only this component can do about it.
 *
 * `state/destination.ts` has already put the destination back on the thread, which is the whole of
 * the fix on a desk. Two things are left, and both are about the thread's COLUMN rather than about
 * the destination's name: on a phone an open workspace takes that column (`threadVisible`), so a
 * thread opened from the drawer would land behind the file tree; and a visitor's conversation is a
 * MODE of that column, so a thread opened while one is on screen would load underneath it.
 *
 * It watches the COUNTER and not the name, because opening a second thread while already on the
 * thread changes no name and must still do both of these (`state/destination.ts` says it in full).
 */
watch(threadRequests, () => {
  drawer.value = false;
  if (phone.value) setPower(false);
  if (websiteDevice.value) closeWebsiteConversation();
});
/**
 * THE COMPOSER'S PICKER SENDING SOMEBODY TO A BRAIN'S SETUP (2026-09-17).
 *
 * A row in the chip's panel that needs a key, an account or a connection asks for that peer's card
 * (`askForBrainCard`); this is the half only App.vue can do, because it owns the pane switch, and
 * `BrainCards.vue` is what takes the id and opens the card. A watcher rather than an emit chain, for
 * `receiveRequested`'s reason: the press is four components down inside the thread column's
 * composer, and none of those four is about brains.
 */
watch(brainCardWanted, (id) => {
  if (id) showPane("settings");
});
</script>

<template>
  <div class="h-full flex flex-col min-h-0" :style="{ background: 'var(--color-void)' }">
    <BootScreen v-if="!ready" />

    <MovedReceipt v-else-if="movedAway" />

    <VaultGate v-else-if="needsUnlock" />

    <template v-else>
      <div class="flex-1 flex min-h-0">
        <!-- The sidebar on a desk: 260 px, or the 56 px rail. -->
        <aside
          class="hidden sm:block shrink-0 transition-[width] duration-150"
          :style="{ width: sidebarRail ? '56px' : '260px' }"
        >
          <Sidebar
            :pane="pane"
            @go="showPane($event)"
            @palette="palette = true"
            @conversation="showConversation($event)"
          />
        </aside>

        <!-- The phone's drawer: the same component, over the pane instead of beside it. -->
        <div v-if="drawer" class="fixed inset-0 z-50 sm:hidden flex">
          <div class="w-[17rem] h-full">
            <Sidebar
              :pane="pane"
              drawer
              @go="showPane($event)"
              @picked="drawer = false"
              @palette="palette = true"
              @conversation="showConversation($event)"
            />
          </div>
          <button type="button" class="flex-1 h-full" style="background: rgba(0, 0, 0, 0.5)" @click="drawer = false" />
        </div>

        <main class="flex-1 min-w-0 min-h-0 flex flex-col">
          <header class="flex items-center gap-2 px-2.5 sm:px-4 h-12 border-b border-[var(--color-line)] shrink-0">
            <button
              type="button"
              class="ia-btn ia-btn-ghost w-8 h-8 sm:hidden"
              :title="t('Menu')"
              @click="drawer = !drawer"
            >
              <TablerIcon name="menu-2" :size="16" />
            </button>
            <AgentFace :size="18" :thinking="busy" paper="var(--color-void)" class="sm:hidden" />

            <!-- Out of Settings in one press, from the header too — the phone has no sidebar to reach for. -->
            <button
              v-if="pane !== 'chat'"
              type="button"
              class="ia-btn ia-btn-ghost w-8 h-8 shrink-0"
              :title="t('Back to the chat')"
              @click="showPane('chat')"
            >
              <TablerIcon name="arrow-left" :size="16" class="ia-flip" />
            </button>
            <div class="min-w-0 flex items-center gap-2">
              <span class="ia-name text-[13px] font-semibold tracking-tight truncate">{{ headline }}</span>
              <span v-if="pane === 'chat'" class="ia-name hidden sm:inline text-[12px] text-[var(--color-ink-faint)] truncate">
                {{ profile?.displayName }}
              </span>
            </div>

            <div class="ms-auto flex items-center gap-1">
              <button
                type="button"
                class="ia-btn ia-btn-ghost h-8 px-2 text-[12px] gap-1.5 hidden sm:flex"
                :title="t('Commands (⌘K)')"
                @click="palette = true"
              >
                <TablerIcon name="command" :size="14" />
                <span class="text-[var(--color-ink-faint)]">K</span>
              </button>
              <button
                type="button"
                class="ia-btn ia-btn-ghost w-8 h-8 hidden sm:flex"
                :class="workspaceOpen ? 'ia-btn-on' : ''"
                :title="workspaceOpen ? t('Hide the workspace') : t('Show the workspace: files, editor, terminal, Git')"
                @click="toggleWorkspace()"
              >
                <TablerIcon name="layout-columns" :size="16" />
              </button>
            </div>
          </header>

          <OfflineBanner />
          <InstallNag />
          <!-- Under the install nag, in the flow: the two bars stack, and neither can cover the
               update line, which floats at the bottom of the screen (BrainBanner.vue says why). -->
          <BrainBanner />

          <div class="flex-1 flex min-h-0">
            <!-- A claim link comes before everything in the body: it is a grant, not a destination. -->
            <ClaimPane
              v-if="claimRequest"
              class="flex-1 min-w-0"
              :request="claimRequest"
              @done="claimRequest = null; showPane('website')"
              @cancel="claimRequest = null"
            />

            <template v-else>
              <div v-if="threadVisible" class="flex-1 min-w-0 min-h-0 relative">
                <!-- A visitor's conversation is a MODE of this column (see `showConversation`), which
                     is why Back is instant: the agent's own thread was never taken down. -->
                <VisitorTimeline
                  v-if="pane === 'chat' && websiteDevice"
                  @back="closeWebsiteConversation()"
                  @thread="closeWebsiteConversation(); showPane('chat')"
                />
                <ThreadPane v-else-if="pane === 'chat'" ref="thread" :compact="workspaceOpen && !phone" />
                <!-- The tasks, in the same column and with the same Back — see the note on `Pane`. -->
                <TasksPane v-else-if="pane === 'tasks'" @thread="showPane('chat')" @conversation="showConversation($event)" />
                <!-- THE WORKSPACE INBOX. Same column, same Back, same rules as Tasks: it is a list
                     somebody works THROUGH beside the agent they are about to ask for a draft, and
                     Settings is where a thing is configured. -->
                <CommsInboxPane v-else-if="pane === 'comms'" />
                <!-- What happened on the websites. Same column, same rules as the inbox above it,
                     and its one way out is the install journey for a browser with nothing to count. -->
                <StatsPane v-else-if="pane === 'stats'" @website="showPane('website')" />
                <ErrorsPane
                  v-else-if="pane === 'errors'"
                  @close="showPane('chat')"
                  @thread="showPane('chat')"
                  @visitor="showConversation($event)"
                />
                <SettingsPane v-else v-model:tab="settingsTab" @close="showPane('chat')" @conversation="showConversation($event)" />
                <!-- One line, six seconds, and never about the conversation already on screen. -->
                <WebsiteToast @open="showConversation($event)" />
                <!-- And the one line a top-up comes home with, which is the only thing in that flow
                     that interrupts anybody (`state/sponsored.ts::finishSponsoredTopUp`). -->
                <SponsoredToast />
              </div>

              <!-- The workspace: a column beside the thread on a desk, the whole screen on a phone. -->
              <div
                v-if="workspaceOpen"
                class="min-w-0 min-h-0"
                :class="
                  phone
                    ? 'flex-1'
                    : 'w-[clamp(320px,40%,560px)] shrink-0 border-s border-[var(--color-line)]'
                "
              >
                <WorkspacePanel />
              </div>
            </template>
          </div>
        </main>
      </div>

      <!-- The phone's four destinations, where a thumb is. -->
      <nav
        class="sm:hidden flex items-stretch border-t border-[var(--color-line)] shrink-0"
        :style="{ background: 'var(--color-panel)', paddingBottom: 'env(safe-area-inset-bottom)' }"
      >
        <button
          v-for="tab in BOTTOM"
          :key="tab.id"
          type="button"
          class="flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-[10px]"
          :class="bottomActive === tab.id ? 'text-[var(--color-ink)]' : 'text-[var(--color-ink-faint)]'"
          @click="bottom(tab.id)"
        >
          <TablerIcon :name="tab.icon" :size="18" />
          {{ tab.label }}
        </button>
      </nav>
    </template>

    <ApprovalsModal />
    <!-- The free-brain banner's road to a credits brain: one modal, not a jump to Settings. -->
    <ActivateBrainModal />
    <!-- A brain card's "Unlock your vault" / "Create your vault" (2026-09-24): mounted here and not in
         the picker, whose floating panel unmounts what it holds (`state/brain-need.ts`). -->
    <VaultModal />
    <CommandPalette
      :open="palette"
      @close="palette = false"
      @go="showPane($event)"
      @conversation="showConversation($event)"
      @tour="tour = true"
    />

    <!-- Over everything, including the boot screen — and beside the branch above rather than in
         front of it, so the app goes on booting behind the film (`tour/TourModal.vue`). -->
    <TourModal v-if="tour" @close="closeTour()" @start="startFromTour()" />
  </div>
</template>
