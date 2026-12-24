/**
 * THE LEFT SIDEBAR'S DOORS, AFTER THE 2026-09-18 RULING.
 *
 * Two things are pinned here, and each is a thing a later builder could undo without the app looking
 * broken:
 *
 *  1. **The five words are gone from the column, in BOTH of its shapes.** The sidebar is rendered
 *     through `vue/server-renderer` — the runner's node rule stands, this needs no document — at
 *     260 px and again as the 56 px rail, because the rail drew the same four buttons as icons and a
 *     removal that only did the wide shape would leave them on every narrowed sidebar.
 *  2. **The panel itself did not go with them.** `openWorkspace` is untouched and every pane is still
 *     reachable: ⌘K has a row for each of the four (`CommandPalette.vue`), the header's layout button
 *     is `toggleWorkspace`, and once the panel is open its own tab strip is `WORKSPACE_PANES`. A
 *     removal that took the last door to the terminal with it would be a feature deleted by accident.
 *
 * And the tile: opening a thread now goes through `state/destination.ts`, so it is held at the store
 * rather than at the button — the whole point of the fix is that no caller has to know about panes.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import Sidebar from "../src/components/Sidebar.vue";
import {
  WORKSPACE_PANES,
  openWorkspace,
  powerPane,
  resetLayout,
  setSidebarRail,
  toggleWorkspace,
  workspaceOpen,
} from "../src/state/layout.js";
import {
  destination,
  resetDestination,
  setDestination,
  showThread,
  threadRequests,
} from "../src/state/destination.js";
import { currentSession, openSession, resetConversation, startNewSession } from "../src/state/conversation.js";

async function sidebar(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const html = await renderToString(createSSRApp(Sidebar as any, { pane: "chat" }));
  return html.replace(/<!--[\s\S]*?-->/g, "");
}

/** The five words the ruling names, each as it appeared: four button labels and one section heading. */
const GONE = ["Files", "Git", "Terminal", "Preview", "Workspace"];

describe("the sidebar's workspace block", () => {
  beforeEach(() => resetLayout());

  it("says none of the five words at 260 px", async () => {
    const html = await sidebar();
    for (const word of GONE) expect(html).not.toContain(word);
    // The column is still the column: the threads, the new thread button and the two destinations.
    expect(html).toContain("New thread");
    expect(html).toContain("Settings");
    expect(html).toContain("Inbox");
  });

  it("says none of the five words as the rail either", async () => {
    setSidebarRail(true);
    const html = await sidebar();
    for (const word of GONE) expect(html).not.toContain(word);
  });
});

describe("the workspace panel's remaining doors", () => {
  beforeEach(() => resetLayout());

  it("opens on a named pane, which is what ⌘K's four rows call", () => {
    expect(workspaceOpen.value).toBe(false);
    openWorkspace("terminal");
    expect(workspaceOpen.value).toBe(true);
    expect(powerPane.value).toBe("terminal");
  });

  it("opens from the header's own button", () => {
    toggleWorkspace();
    expect(workspaceOpen.value).toBe(true);
  });

  it("still carries a tab for each of the four the sidebar used to list", () => {
    const tabs = WORKSPACE_PANES.map((pane) => pane.id);
    for (const id of ["files", "git", "terminal", "preview"]) expect(tabs).toContain(id);
  });
});

/**
 * THE TILE, FROM WHEREVER THE PERSON WAS.
 *
 * The press itself is one line in `SessionsList.vue` (`open(id)`), and what it reaches is
 * `state/sessions.ts::open` → `state/conversation.ts::openSession`. So the honest place to hold the
 * rule is there: a thread that is loaded is a thread that is SHOWN, whatever the destination was.
 */
describe("opening a thread from another destination", () => {
  beforeEach(() => {
    resetDestination();
    resetConversation();
  });

  it("comes back to the thread from a settings page, with that session loaded", () => {
    setDestination("settings");
    openSession("ses_42", [{ role: "user", content: "hello" }]);
    expect(destination.value).toBe("chat");
    expect(currentSession.value).toBe("ses_42");
  });

  it("comes back to the thread from the inbox as well", () => {
    setDestination("comms");
    openSession("ses_7", []);
    expect(destination.value).toBe("chat");
    expect(currentSession.value).toBe("ses_7");
  });

  it("does the same for a new thread started from a settings page", () => {
    setDestination("settings");
    openSession("ses_7", []);
    setDestination("tasks");
    startNewSession();
    expect(destination.value).toBe("chat");
    expect(currentSession.value).toBe(null);
  });

  /**
   * The counter, which is what `App.vue` watches to close the phone's workspace and to leave a
   * visitor's conversation. It has to move on EVERY open, including the ones that change no name —
   * a watcher on the name alone would fire for the first thread and for no other.
   */
  it("counts every open, even the ones that do not change the destination", () => {
    const before = threadRequests.value;
    openSession("ses_1", []);
    openSession("ses_2", []);
    showThread();
    expect(threadRequests.value).toBe(before + 3);
  });
});
