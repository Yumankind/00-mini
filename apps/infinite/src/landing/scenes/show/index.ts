/**
 * THE `#guide` BAND'S FOUR MOVING FIGURES, by the id `features.ts` gives each spotlit row.
 *
 * The words a reader reads (title, line, footnote) are the feature row's, and live in `features.ts` so
 * `/features` says the same thing. What lives HERE is only what belongs to the picture: its component
 * and its `aria` sentence — which, as for the reels (`scenes/index.ts`), is never the caption repeated
 * but a description of what the drawing shows, for a reader who cannot see it.
 *
 * ENGLISH, like the rest of the landing's marketing copy.
 *
 * The contract is the reels' own: `{ progress, active }`, a pure function of progress, no timer.
 */
import type { Component } from "vue";
import type { Feature } from "../../features.js";
import ShowPoint from "./Point.vue";
import ShowFill from "./Fill.vue";
import ShowPages from "./Pages.vue";
import ShowCards from "./Cards.vue";

export type ShowcaseId = NonNullable<Feature["showcase"]>;

export interface ShowScene {
  component: Component;
  aria: string;
}

export const SHOW_SCENES: Record<ShowcaseId, ShowScene> = {
  point: {
    component: ShowPoint,
    aria: "A portrait studio's page. A visitor asks where to book; a pointer flies from the chat to the Book a sitting button, the page dims around it, and the agent's face says what the button opens.",
  },
  fill: {
    component: ShowFill,
    aria: "A booking form filling itself in while a line reads Filling in the form: a name is typed, a date chosen, a box ticked and a time picked. A pointer then rests on the Send request button, unpressed, and the face says to check it and press Send.",
  },
  pages: {
    component: ShowPages,
    aria: "A chat open over the studio's Sessions page. The visitor asks to book, a line reads Opening the page, the address changes to the booking page, and the same open chat answers from there.",
  },
  cards: {
    component: ShowCards,
    aria: "A chat in two turns. A line reads Checking availability and a card lists three free times on Saturday; then a line reads Creating your booking and a card shows the request sent, with a Pay 40 euros link.",
  },
};
