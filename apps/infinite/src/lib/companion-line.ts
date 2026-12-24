/**
 * ONE SENTENCE ABOUT THIS COMPUTER, said the same way everywhere it is said.
 *
 * WHY A PURE FUNCTION AND NOT THREE TEMPLATES. The card, the picker and anything that grows a
 * companion row later are answering the same question, and the moment two of them answer it with
 * two different sentences the person has to work out which screen is lying. So the STATE → LINE
 * mapping is here (and tested), the words are in `CompanionLine.vue` where `t()` can see them as
 * literals, and no component writes prose of its own about the companion again.
 *
 * The `kind` is the key into those words; `retry` says whether the line carries the button, which is
 * a property of the STATE (there is nothing to retry while it is still trying) rather than a choice
 * each screen makes; `tone` is the same four-value vocabulary `lib/readiness.ts` uses for brains, so
 * a companion row and a brain row beside it are coloured by one rule.
 */
import type { CompanionStatus } from "../companion/schedule.js";
import type { ReadyTone } from "./readiness.js";

export type CompanionLineKind =
  /** A phone. `00d` cannot be here, so nothing is said at all — not even "not found". */
  | "hidden"
  /** The ladder is running: somewhere between the first probe and the fifth refusal. */
  | "looking"
  /** Five refusals. The sentence names what to do, and the button does the rest. */
  | "gave-up"
  /** An engine is there and does not know this browser yet. */
  | "found"
  /** Paired, signed, working. */
  | "connected";

export interface CompanionLine {
  kind: CompanionLineKind;
  /** Does this line carry a Retry button? Only the give-up does: the rest are already moving. */
  retry: boolean;
  tone: ReadyTone;
}

export interface CompanionLineState {
  status: CompanionStatus;
  /** Has the ladder run out? `state/companion.ts` holds it; `companion/schedule.ts` decides it. */
  gaveUp: boolean;
}

export function companionLine(state: CompanionLineState): CompanionLine {
  switch (state.status) {
    case "not-a-desktop":
      return { kind: "hidden", retry: false, tone: "off" };
    case "paired":
      return { kind: "connected", retry: false, tone: "ok" };
    case "found":
      return { kind: "found", retry: false, tone: "ok" };
    default:
      // `idle`, `probing` and `unreachable`. The last one is two different sentences depending on
      // whether anything is still going to happen — which is the whole of what `gaveUp` is for, and
      // why "unreachable" alone was never enough to render.
      return state.gaveUp
        ? { kind: "gave-up", retry: true, tone: "warn" }
        : { kind: "looking", retry: false, tone: "busy" };
  }
}
