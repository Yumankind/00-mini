/**
 * HOW MUCH MEMORY THIS DEVICE WILL ACTUALLY LEND A MODEL — the gate that was missing (2026-09-12).
 *
 * TWO FAULTS, AND THIS FILE IS THE FIRST. A brain that cannot fit the device was offered as that
 * device's DEFAULT. `hosts` says which HARNESS a row belongs to — a phone or a
 * computer — and that is a true and useful distinction, but it is not a memory budget: "a phone" is a
 * 1 GB Android and a 8 GB iPhone 17 Pro, and an iPhone tab is capped far below what the phone has.
 * So there is a second question, asked here, with a number: what is the row's PEAK need, and does it
 * fit what a tab on this CLASS of device may hold. The second fault — a load that took the tab down
 * being retried on the next visit — is `state/local-crash.ts`.
 *
 * WHY THIS MODULE IMPORTS NOTHING. The embed (`embed/src/local-ai.ts`) asks the same question about
 * its own one-row offer, and `vite.embed.config.ts` inlines dynamic imports into a script with a
 * 60 KB budget: an import of `@00/agent-models` from here would drag three WebGPU runtimes into
 * `e.js`. Everything in this file is arithmetic over `navigator`, so there is nothing to import.
 * `fitsDevice` — the row-shaped gate, which needs the catalogue's vocabulary — lives one file over in
 * `lib/litert-catalog.ts`, beside `rowsForHost`.
 *
 * WHY THE NUMBERS ARE CONSERVATIVE ON PURPOSE. Being wrong in one direction costs a person a row they
 * could have run and a sentence telling them where to run it; being wrong in the other kills their
 * tab, twice, and then shows them a browser error page. Those are not symmetric, so every rounding
 * here goes the same way.
 */

/**
 * The three answers, and why iOS is its own word rather than a number.
 *
 * `phone-ios` is not "a phone with less memory": it is a different LIMIT ENTIRELY. iOS gives a tab a
 * hard per-process ceiling enforced by jetsam, it is far below the device's RAM, and Safari exposes
 * no way to ask what it is — `navigator.deviceMemory` is a Chromium API and iOS does not implement
 * it, on any browser, because every browser there is WebKit. So the iOS budget is a constant and the
 * Android one is measured; a single "phone" class would have to pick one of those two behaviours and
 * be wrong about the other.
 */
export type DeviceMemoryClass = "phone-ios" | "phone" | "desktop";

/**
 * What an iPhone Safari tab may hold before the OS kills it — the number the whole gate turns on.
 *
 */
export const IOS_TAB_CEILING_MB = 900;

/**
 * What the page itself is already holding when a model asks for its memory.
 *
 * The bundle and its Vue tree, the workspace in OPFS with whatever is open, the transcript, the
 * crawl index, and — the big one — ONNX Runtime Web's wasm heap and WebGPU's own allocations before
 * a single weight is read. 120 MB is deliberately a round number: it is not measured per device and
 * cannot be, and its job is to stop the budget from being spent to the last byte by a model that then
 * has nowhere to put a KV cache.
 */
export const APP_FOOTPRINT_MB = 120;

/** What is left for a model on an iPhone: 780 MB. The one number this file is really about. */
export const PHONE_IOS_BUDGET_MB = IOS_TAB_CEILING_MB - APP_FOOTPRINT_MB;

/**
 * The share of a phone's RAM a tab may spend on a model, where the phone will say how much it has.
 *
 * `navigator.deviceMemory` reports the device's total in GB, rounded down to a power of two and
 * capped at 8 by the spec, so it is coarse by design. Three eighths of it is what is left after the
 * OS, the other apps, the browser's other tabs and this page's own footprint — and it lands the most
 * common reported value, 4 GB, on 1.5 GB, which is the default below.
 */
export const PHONE_MEMORY_SHARE = 0.375;

/** An Android that will not say: 1.5 GB, i.e. the same answer a `deviceMemory` of 4 would give. */
export const PHONE_DEFAULT_BUDGET_MB = 1500;

/** A phone that claims 1 GB is still not given less than this; below it nothing local is possible. */
export const PHONE_BUDGET_MIN_MB = 384;

/**
 * And an 8 GB Android is not given 3 GB.
 *
 * `deviceMemory` caps at 8, so a flagship and a laptop-class tablet report the same number, and a
 * phone's GPU is not a laptop's whatever its RAM says. 2 GB is where the phone rows stop being
 * plausible, and a person on a device that really can do more is one tap from a computer.
 */
export const PHONE_BUDGET_MAX_MB = 2000;

/** What this module reads. Injectable so a test can be four devices without a browser. */
export interface DeviceMemoryView {
  navigator?: {
    userAgent?: string;
    platform?: string;
    maxTouchPoints?: number;
    /** Chromium only, in GB, a power of two, capped at 8. Absent on every WebKit browser. */
    deviceMemory?: number;
  };
}

function nav(view: DeviceMemoryView): NonNullable<DeviceMemoryView["navigator"]> {
  return view?.navigator ?? {};
}

/**
 * WHICH CLASS OF DEVICE THIS TAB IS.
 *
 * THE iPadOS-AS-A-MAC PROBLEM, and the test the industry settled on. Since iPadOS 13 an iPad's
 * default "Request Desktop Website" behaviour reports `Macintosh; Intel Mac OS X` with `platform`
 * `MacIntel` — the user agent of a Mac, on a device with an iPad's tab ceiling. There is no string
 * that separates them. What does is `navigator.maxTouchPoints`: a Mac reports 0, an iPad reports 5.
 * So a Mac-looking agent with touch points is an iPad, and it is answered `phone-ios`, which is the
 * conservative reading — an iPad's ceiling is higher than an iPhone's, and the row it would unlock is
 * one that crashed an iPhone.
 *
 * WHY THE WINDOW IS NOT CONSULTED, unlike `thisHost`. That function is about whether there is ROOM
 * FOR A PICKER, which is a question about a window and changes when one is resized. This is about
 * what the operating system will let the process allocate, which a narrow window does not change: a
 * Mac dragged to 300px wide is still a Mac, and an iPhone in landscape is still an iPhone.
 */
export function deviceMemoryClass(view: DeviceMemoryView = globalThis as never): DeviceMemoryClass {
  const n = nav(view);
  const ua = n.userAgent ?? "";
  const platform = n.platform ?? "";
  const touch = typeof n.maxTouchPoints === "number" ? n.maxTouchPoints : 0;
  if (/iPhone|iPod|iPad/i.test(ua) || /^iP(hone|ad|od)/i.test(platform)) return "phone-ios";
  // ANDROID IS ASKED BEFORE THE iPad TEST, and the order is load-bearing rather than tidy: a user
  // agent that says Android IS Android, and `platform` on such a device is not always `Linux armv8l`
  // — a device-emulation mode, an embedded webview, a spoofing extension can all leave `MacIntel`
  // behind a phone's user agent, and the rule below would then read a touch-enabled Android as an
  // iPad and give it 780 MB it did not need.
  if (/Android/i.test(ua)) return "phone";
  // The iPad wearing a Mac's user agent: Mac words, and a touchscreen no Mac has.
  if ((/Macintosh/i.test(ua) || platform === "MacIntel") && touch > 1) return "phone-ios";
  // Everything else is a computer, which is the reading that offers MORE rather than fewer — the same
  // direction `thisHost` falls in when it cannot tell, and for the same reason.
  return "desktop";
}

/**
 * IS THIS BROWSER WEBKIT — the second thing a row can be refused for (2026-09-13).
 *
 * WHY IT IS ASKED AT ALL. ONNX Runtime Web's WebGPU backend runs away with memory on WebKit 26
 * ([onnxruntime#26827](https://github.com/microsoft/onnxruntime/issues/26827)): allocations are not
 * released between graph runs and a tab climbs until the OS takes it. That is not a size problem —
 * a 240 MB row fails the same way a 3 GB one does — so `fitsBudget` cannot express it and a second
 * predicate has to. It refuses a RUNTIME on a browser engine, and it is temporary by construction:
 * the day the bug is fixed this function and the one line that calls it are deleted together.
 *
 * WHY DESKTOP SAFARI TOO, and not only the phone. The bug is WebKit's, not iOS's, and a Mac has more
 * memory to run away with rather than less. Being wrong here costs a Safari owner one runtime and a
 * sentence saying so; being wrong the other way costs them the tab they were working in.
 *
 * THE TEST, and why it is that shape. Every browser on iOS and iPadOS is WebKit whatever its name
 * says — Chrome there is `CriOS`, Firefox is `FxiOS`, Edge is `EdgiOS`, and all three are WebKit
 * underneath — so an iOS user agent answers `true` before anything else is read. On a computer the
 * only honest signal is the old one: Chrome, Edge and every Chromium put `Chrome`/`Chromium` in the
 * user agent AND keep `Safari` there for compatibility, so `Safari` means WebKit only when neither
 * of those words is present. Firefox on the desktop says neither and is correctly answered `false`.
 */
export function isWebKitBrowser(view: DeviceMemoryView = globalThis as never): boolean {
  const n = nav(view);
  const ua = n.userAgent ?? "";
  const platform = n.platform ?? "";
  // iOS and iPadOS: WebKit is the only engine allowed, so the browser's own name proves nothing.
  if (/iPhone|iPod|iPad|CriOS|FxiOS|EdgiOS/i.test(ua) || /^iP(hone|ad|od)/i.test(platform)) return true;
  // An iPad asking for the desktop site wears a Mac's user agent; `maxTouchPoints` is what tells it
  // apart from a Mac, exactly as in `deviceMemoryClass`. Either way it is Safari, so it is WebKit.
  if (/Chrome|Chromium|Edg\//i.test(ua)) return false;
  return /Safari/i.test(ua);
}

/** The device's RAM in GB where the browser will say, and nothing where it will not. */
export function deviceMemoryGb(view: DeviceMemoryView = globalThis as never): number | undefined {
  const gb = nav(view).deviceMemory;
  return typeof gb === "number" && Number.isFinite(gb) && gb > 0 ? gb : undefined;
}

/**
 * The megabytes a model may peak at on this class of device.
 *
 * A desktop is `Infinity` and that is not laziness: a computer's limit is its GPU's, `vramMb` is
 * already that number for the rows that publish one, and a laptop that cannot manage a 3 GB row
 * fails at session creation with a message rather than by having its tab killed. The classes that get
 * a number are the two where the process dies first and says nothing.
 */
export function deviceBudgetMb(cls: DeviceMemoryClass, gb?: number): number {
  if (cls === "desktop") return Number.POSITIVE_INFINITY;
  if (cls === "phone-ios") return PHONE_IOS_BUDGET_MB;
  if (gb === undefined) return PHONE_DEFAULT_BUDGET_MB;
  const share = Math.round(gb * 1024 * PHONE_MEMORY_SHARE);
  return Math.min(PHONE_BUDGET_MAX_MB, Math.max(PHONE_BUDGET_MIN_MB, share));
}

/** Does a peak of this many megabytes fit? The one comparison, so nobody writes `<=` twice. */
export function fitsBudget(peakMb: number, cls: DeviceMemoryClass, gb?: number): boolean {
  if (!Number.isFinite(peakMb) || peakMb <= 0) return true;
  return peakMb <= deviceBudgetMb(cls, gb);
}

/** The whole question in one call, for a caller that has only a peak and a `navigator`. */
export function fitsThisDevice(peakMb: number, view: DeviceMemoryView = globalThis as never): boolean {
  return fitsBudget(peakMb, deviceMemoryClass(view), deviceMemoryGb(view));
}
