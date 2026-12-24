/**
 * THE TWO REELS, as data — seven scenes each, in the order the plan fixes
 *.
 *
 * The captions and the aria sentences live HERE and not in the scene components, because they are
 * the half's voice rather than the drawing's: phase B and phase C replace every component in this
 * file without touching a word of the copy, and a caption that travelled with its graphic would be
 * re-written fourteen times by two builders who never read each other's prose.
 *
 * ENGLISH, ON PURPOSE. The landing's marketing copy is not keyed this round: what is keyed is the INTERACTIVE product UI — the demo bar, the
 * owner view, the tour — because those are the app speaking, and this is an advertisement.
 *
 * The `aria` sentence is never the caption repeated. A reader using a screen reader gets the caption
 * as text already; what they cannot get is what the picture shows, so that is what it says.
 */

import type { Scene } from "../reel.js";

import WebCorner from "./web/Corner.vue";
import WebOwner from "./web/Owner.vue";
import WebJourney from "./web/Journey.vue";
import WebLeads from "./web/Leads.vue";
import WebFaces from "./web/Faces.vue";
import WebPlacement from "./web/Placement.vue";
import WebInstall from "./web/Install.vue";

/**
 * The Code half's seven, re-exported unchanged from the module they live in.
 *
 * THEY MOVED because the tour (`src/tour/tour.ts`) mounts five of them and none of the Websites
 * ones, and importing them through THIS file — which pulls in fourteen components — would carry the
 * Websites reel into the app's chunk to draw a terminal. Everybody who wants both halves still asks
 * here, and the list itself is `./code/scenes.ts`.
 */
export { CODE_SCENES } from "./code/scenes.js";

/** 00 Mini for Websites — a companion for your visitors. */
export const WEB_SCENES: Scene[] = [
  {
    id: "corner",
    caption: "Answers from your pages. No backend.",
    aria: "A page of a portrait studio, with a launcher pill appearing in the bottom corner, opening, and answering a question from a line of the page itself.",
    component: WebCorner,
  },
  {
    id: "owner",
    caption: "You see it, live.",
    aria: "An owner's sidebar reading one talking now, with the visitor given a name and a face, and two quieter visitors under them.",
    component: WebOwner,
  },
  {
    id: "journey",
    caption: "Every step, and what broke.",
    aria: "A four step timeline of one visit — a page, a click, three quarters read — ending on a red row where the page threw an error.",
    component: WebJourney,
  },
  {
    id: "leads",
    caption: "When it can't, it asks for a way to reach them.",
    aria: "A request to talk to a human, the agent asking for a way to reach them, an email being typed into a short form, and the owner's new lead notice.",
    component: WebLeads,
  },
  {
    id: "faces",
    caption: "Pick a face. It has moods.",
    aria: "Six faces in a row — the 00 pixel face on its dark plate and five bloub creatures, each a different body and colour — every one of them changing expression in turn.",
    component: WebFaces,
  },
  {
    id: "placement",
    caption: "Put it where you like.",
    aria: "A launcher pill moving from one corner of a page to each of the others, changing size, becoming a full-height drawer, and turning dark.",
    component: WebPlacement,
  },
  {
    id: "install",
    caption: "Paste one line. Free.",
    aria: "A single script tag typing itself out beside a copy button, which becomes a tick.",
    component: WebInstall,
  },
];
