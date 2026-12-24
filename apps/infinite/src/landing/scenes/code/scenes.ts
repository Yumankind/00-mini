/**
 * THE CODE REEL, as data — seven scenes in the order the plan fixes
 *.
 *
 * IT IS ITS OWN MODULE, and that is a payload decision rather than a filing one. Two surfaces mount
 * these scenes: the landing's reel, which wants both halves, and the tour at `/app?tour`
 * (`src/tour/tour.ts`), which wants five of THESE and none of the Websites ones. Reached through
 * `scenes/index.ts` — which imports fourteen components — the tour would carry the Websites reel into
 * the app's lazy chunk to draw a terminal. So the list lives here, and `scenes/index.ts` re-exports it
 * unchanged for everybody who wants both.
 *
 * The captions and the aria sentences live in this file and NOT in the components, because they are
 * the half's voice rather than the drawing's: a caption that travelled with its graphic would be
 * rewritten every time a scene was redrawn.
 *
 * ENGLISH, ON PURPOSE: the landing is an advertisement, and what is keyed is the
 * INTERACTIVE product UI — the demo bar, the owner view, the tour.
 *
 * The `aria` sentence is never the caption repeated. A reader using a screen reader gets the caption
 * as text already; what they cannot get is what the picture shows, so that is what it says.
 */

import type { Scene } from "../../reel.js";

import CodeTerminal from "./Terminal.vue";
import CodeFiles from "./Files.vue";
import CodeGit from "./Git.vue";
import CodePhone from "./Phone.vue";
import CodeMove from "./Move.vue";
import CodeBrains from "./Brains.vue";
import CodeFace from "./Face.vue";

/** 00 Mini Code — a coding agent in your tab. */
export const CODE_SCENES: Scene[] = [
  {
    id: "terminal",
    caption: "a shell, a filesystem, npm — in the browser",
    aria: "A terminal prompt types a directory listing, and the files appear one line at a time.",
    component: CodeTerminal,
  },
  {
    id: "files",
    caption: "Write it, run it, see it.",
    aria: "Three panes side by side: a file tree, an editor, and a preview window rendering a page.",
    component: CodeFiles,
  },
  {
    id: "git",
    caption: "Real Git. Clone, commit, push.",
    aria: "A row of commits along a line, with a branch that leaves it and merges back.",
    component: CodeGit,
  },
  {
    id: "phone",
    caption: "On your phone too.",
    aria: "The same session drawn on a phone, with four tabs along the bottom.",
    component: CodePhone,
  },
  {
    id: "move",
    caption: "Carry it. One file. A QR code.",
    aria: "A QR code beside six words, and an arrow carrying the agent from one device to another.",
    component: CodeMove,
  },
  {
    id: "brains",
    caption: "Runs on your GPU. Or your keys. Offline.",
    aria: "A download bar filling, which becomes the words local AI on this device.",
    component: CodeBrains,
  },
  {
    id: "face",
    caption: "It has a face, and it reacts.",
    aria: "The eight by eight pixel face changing through four moods.",
    component: CodeFace,
  },
];
