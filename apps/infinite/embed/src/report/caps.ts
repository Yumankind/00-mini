/**
 * WHAT A PROBLEM REPORT CAN BE MADE WITH, ON THIS PAGE AND THIS DEVICE.
 *
 * The agent must only offer a report that can actually be made. Two things can make one: the
 * separate `@overblast/feedback` library, when the site has it (it says so through
 * `InfiniteAgent.feedback.announce`), and the embed's own pointer, when the owner turned
 * `capabilities.feedback` on. This file holds the shape both of them describe, the embed's own
 * answer, the merge (the library wins when it is there, because one picker files one report), and
 * the one line the model is told. Pure, so every case is a test in node.
 *
 * NOTHING HERE IS TRUSTED BY THE WORKER. These claims decide what the model is told and whether the
 * `report_problem` tool exists; what the worker accepts is still decided by the device signature and
 * the app's feedback key.
 */

export interface FeedbackCapabilities {
  /** A feedback path exists: the library with a key, or the embed's own picker. */
  available: boolean;
  source: "library" | "embed";
  /** Can point at an element on this page (false inside a cross-origin frame). */
  picker: boolean;
  /** A capture path exists (the library's built-in render or the site's hook). */
  screenshot: boolean;
  /** DeviceMotion present and permitted. */
  shake: boolean;
  /** Mouse or touch, so the agent says "click" or "tap". */
  pointer: "fine" | "coarse";
  /**
   * THE KINDS OF REPORT THE KEY TAKES: the
   * library announces its key's; absent means unknown, which is all four. The card and the entry offer only these
   * (`allowedCategories`), a single one is no choice at all, and `report_problem`'s argument outside them is ignored.
   */
  categories?: ReportCategory[];
}

export const REPORT_CATEGORIES = ["bug", "idea", "question", "other"] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** What may be filed: the announced list, or all four when nobody said. Never empty. */
export function allowedCategories(caps: Pick<FeedbackCapabilities, "categories">): ReportCategory[] {
  return caps.categories?.length ? caps.categories : [...REPORT_CATEGORIES];
}

/** The category to file: the one asked for when it is allowed, else `bug` when that is, else the first allowed. */
export function categoryFor(asked: unknown, allowed: readonly ReportCategory[]): ReportCategory {
  if (allowed.includes(asked as ReportCategory)) return asked as ReportCategory;
  return allowed.includes("bug") ? "bug" : allowed[0]!;
}

/** Nothing can be reported: the answer before anyone has said anything, and after a "forget me". */
export const NO_REPORTS: FeedbackCapabilities = {
  available: false,
  source: "embed",
  picker: false,
  screenshot: false,
  shake: false,
  pointer: "fine",
};

/** The browser facts the embed's own answer is made of, injected so a test is a plain object. */
export interface PageFacts {
  /** True when this page runs in a frame whose parent is another origin. */
  crossOriginFrame: boolean;
  /** `typeof DeviceMotionEvent !== "undefined"`. */
  motion: boolean;
  /** True when motion needs a permission the page has not been granted (iOS's `requestPermission`). */
  motionNeedsPermission: boolean;
  /** `matchMedia("(pointer: coarse)").matches`. */
  coarse: boolean;
}

/** The facts, read from the live window. Never throws: a page that hides one reads as "no". */
export function readPageFacts(win: Window | undefined = typeof window === "undefined" ? undefined : window): PageFacts {
  if (!win) return { crossOriginFrame: false, motion: false, motionNeedsPermission: false, coarse: false };
  let crossOriginFrame = false;
  try {
    // Reading a cross-origin parent's location throws; a same-origin parent (or none) answers.
    crossOriginFrame = win.top !== win && !win.top?.location.href;
  } catch {
    crossOriginFrame = true;
  }
  const motionCtor = (win as unknown as { DeviceMotionEvent?: { requestPermission?: unknown } }).DeviceMotionEvent;
  let coarse = false;
  try {
    coarse = !!win.matchMedia?.("(pointer: coarse)").matches;
  } catch {
    coarse = false;
  }
  return {
    crossOriginFrame,
    motion: typeof motionCtor === "function" || typeof motionCtor === "object",
    motionNeedsPermission: !!motionCtor && typeof motionCtor.requestPermission === "function",
    coarse,
  };
}

/**
 * THE EMBED'S OWN ANSWER, for its own pointer.
 *
 * `on` is the whole of the owner's side: a registry (so the report has a device to be filed with),
 * `capabilities.messages` and `capabilities.feedback` (the panel's own `feedbackOn()` reads the same
 * three), and the device not forgotten. The screenshot is false because the embed has no capture of
 * its own; the shake is reported for what it is, although the embed's own flow has no shake trigger.
 */
export function ownCapabilities(on: boolean, facts: PageFacts): FeedbackCapabilities {
  if (!on) return { ...NO_REPORTS, pointer: facts.coarse ? "coarse" : "fine" };
  return {
    available: true,
    source: "embed",
    picker: !facts.crossOriginFrame,
    screenshot: false,
    shake: facts.motion && !facts.motionNeedsPermission,
    pointer: facts.coarse ? "coarse" : "fine",
  };
}

/** A library's announcement, re-typed field by field: it is another script's object. */
export function toCapabilities(raw: unknown): FeedbackCapabilities | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  // Only the four the contract knows, each once; an empty or unreadable list is "not said" (all four).
  const categories = Array.isArray(r.categories) ? REPORT_CATEGORIES.filter((c) => (r.categories as unknown[]).includes(c)) : [];
  return {
    available: r.available === true,
    source: "library",
    picker: r.picker === true,
    screenshot: r.screenshot === true,
    shake: r.shake === true,
    pointer: r.pointer === "coarse" ? "coarse" : "fine",
    ...(categories.length ? { categories } : {}),
  };
}

/** THE LIBRARY WINS when it is there and can report; otherwise the embed's own; otherwise nothing. */
export function mergeCapabilities(own: FeedbackCapabilities, library: FeedbackCapabilities | null): FeedbackCapabilities {
  if (library?.available) return library;
  if (own.available) return own;
  return { ...NO_REPORTS, pointer: library?.pointer ?? own.pointer };
}

/**
 * THE ONE LINE THE MODEL IS TOLD, and only when a report can be made. In the voice of
 * `tools/index.ts::capabilityPromptLines`: English, plain, what is true and what to do about it.
 * "tap" or "click" by the pointer, so the agent says the word for the device in the visitor's hand.
 * Empty when nothing is available: the tool is not registered then either, and nothing is said.
 */
export function reportPromptLine(caps: FeedbackCapabilities): string {
  if (!caps.available) return "";
  const verb = caps.pointer === "coarse" ? "tap" : "click";
  const point = caps.picker ? `, and ${verb} the part of the page that is wrong to point at it` : "";
  const shot = caps.screenshot ? " They can add a screenshot if they choose." : "";
  return (
    `This visitor can report a problem with this page to the site's team from the chat${point}.${shot} ` +
    "When they describe something broken, offer it with report_problem; nothing is sent until they press Send."
  );
}

/** A report being written, kept for this tab and app until it is sent, let go or cleared (`clear.ts` has the same words). */
export const reportDraftKey = (appId: string): string => `infinite-agent:report:${appId}`;
