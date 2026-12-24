/**
 * WHICH SCREEN THE MAIN COLUMN IS SHOWING — the thread, Settings, the tasks, the errors, the inbox.
 *
 * THE FIX IS HERE AND NOT IN THE TILE. A destination that only a component can change is a
 * destination every other road has to be taught about one at a time: the palette's "New thread", a
 * task hand-off, an error thread, a notification. One store, `showThread()` called by the store that
 * loads a thread (`state/conversation.ts`), and every road arrives.
 *
 * WHY THERE IS A COUNTER AS WELL AS A NAME. "Open this thread" is an EVENT, and the destination is a
 * STATE: opening a second thread while already on the thread changes no name, so a watcher on the
 * name alone would not fire — and the two things `App.vue` must still do on each open (close the
 * phone's workspace, which takes the thread's column, and leave a visitor's conversation, which is a
 * mode of that column) would happen for the first thread and for no other. The counter is what a
 * watcher can hold onto.
 *
 * The visitor conversation is deliberately NOT closed from here: `state/website-thread.ts` imports
 * the conversation store, so this module closing it would be a cycle. `App.vue` owns that half, and
 * it owns it in one watcher rather than in every caller.
 */
import { computed, ref } from "vue";

/**
 * The six screens the main column has. `"comms"` is the connected workspace's inbox and is spelled
 * that way for `App.vue`'s reason: `"inbox"` already names the Settings tab holding this agent's own
 * website visitors, and two destinations spelled the same in one union is a bug that type-checks.
 *
 */
export type Destination = "chat" | "settings" | "tasks" | "errors" | "comms" | "stats";

const current = ref<Destination>("chat");
const opens = ref(0);

/** What the main column is showing. Read by `App.vue` and by the sidebar, written through the two calls below. */
export const destination = computed(() => current.value);

/** How many times a thread has been asked for. Only a watcher reads it; the number itself means nothing. */
export const threadRequests = computed(() => opens.value);

/** Go to a named screen. The Settings TAB is `App.vue`'s, because only Settings has tabs. */
export function setDestination(next: Destination): void {
  current.value = next;
}

/**
 * A thread was opened or started: show it, wherever the person was.
 *
 * Called by `state/conversation.ts` for both roads — loading a stored session and starting a fresh
 * one — so the sidebar's tile, the sidebar's New thread, ⌘K, a task hand-off and an error thread all
 * land in the same place without any of them knowing about panes.
 */
export function showThread(): void {
  current.value = "chat";
  opens.value += 1;
}

/** Test seam. */
export function resetDestination(): void {
  current.value = "chat";
  opens.value = 0;
}
