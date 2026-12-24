/**
 * THE MEMORY GATE (2026-09-12) — the fix for an iPhone that Safari gave up on.
 *
 */
import { describe, expect, it } from "vitest";
import { LOCAL_MODEL_CATALOG, WEBLLM_CATALOG, WEBLLM_DEFAULT_MODEL_ID, mergeMirrorCatalog } from "@00/agent-models";
import {
  APP_FOOTPRINT_MB,
  IOS_TAB_CEILING_MB,
  PHONE_BUDGET_MAX_MB,
  PHONE_BUDGET_MIN_MB,
  PHONE_DEFAULT_BUDGET_MB,
  PHONE_IOS_BUDGET_MB,
  deviceBudgetMb,
  deviceMemoryClass,
  deviceMemoryGb,
  fitsBudget,
  fitsThisDevice,
  isWebKitBrowser,
} from "../src/lib/device-memory.js";
import {
  deviceGate,
  defaultRow,
  fitsDevice,
  localCatalogRows,
  onnxBlockedHere,
  peakMemoryMb,
  phoneRow,
  rowsForHost,
  runsHere,
  staleLocalChoice,
} from "../src/lib/litert-catalog.js";

/** The four devices, as their browsers actually describe themselves. */
const IPHONE = {
  navigator: {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    platform: "iPhone",
    maxTouchPoints: 5,
  },
};
/** iPadOS since 13, with "Request Desktop Website" on by default: a Mac's words, an iPad's ceiling. */
const IPAD_AS_MAC = {
  navigator: {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
    platform: "MacIntel",
    maxTouchPoints: 5,
  },
};
const ANDROID = {
  navigator: {
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    platform: "Linux armv8l",
    maxTouchPoints: 5,
    deviceMemory: 4,
  },
};
const MAC = {
  navigator: {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    platform: "MacIntel",
    maxTouchPoints: 0,
    deviceMemory: 8,
  },
};

/**
 * EVERY ROW THE PICKER DRAWS, all three runtimes (2026-09-13) — `localCatalogRows(null)` rather than
 * the LiteRT/ONNX merge alone, because the rows a phone can actually hold are web-llm's and a gate
 * tested against a list that does not contain them is a gate tested against yesterday.
 *
 * `litertOnly` is kept beside it for the assertions that are about the LiteRT/ONNX half specifically.
 */
const rows = localCatalogRows(null);
const litertOnly = mergeMirrorCatalog(null, LOCAL_MODEL_CATALOG);
const qwen = rows.find((r) => r.id === "qwen3.5-0.8B-onnx-q4f16");

describe("which class of device this is", () => {
  it("reads an iPhone off its user agent", () => {
    expect(deviceMemoryClass(IPHONE)).toBe("phone-ios");
  });

  it("catches the iPad that calls itself a Mac, by its touch points", () => {
    // THE ONE TEST THAT CANNOT BE DONE ON STRINGS. iPadOS sends a Mac's user agent and `MacIntel`;
    // only `maxTouchPoints` separates them, and a Mac reports 0.
    expect(deviceMemoryClass(IPAD_AS_MAC)).toBe("phone-ios");
    expect(deviceMemoryClass(MAC)).toBe("desktop");
  });

  it("reads an Android as the measurable phone", () => {
    expect(deviceMemoryClass(ANDROID)).toBe("phone");
    expect(deviceMemoryGb(ANDROID)).toBe(4);
  });

  it("says desktop when it cannot tell — the reading that offers more, not fewer", () => {
    expect(deviceMemoryClass({})).toBe("desktop");
    expect(deviceMemoryClass({ navigator: {} })).toBe("desktop");
    expect(deviceMemoryGb({ navigator: {} })).toBeUndefined();
    expect(deviceMemoryGb({ navigator: { deviceMemory: 0 } })).toBeUndefined();
  });

  it("does not ask iOS for a deviceMemory it has never implemented", () => {
    expect(deviceMemoryGb(IPHONE)).toBeUndefined();
    // …and the budget is a constant there rather than the Android default.
    expect(deviceBudgetMb("phone-ios")).toBe(PHONE_IOS_BUDGET_MB);
    expect(PHONE_IOS_BUDGET_MB).toBe(IOS_TAB_CEILING_MB - APP_FOOTPRINT_MB);
  });
});

describe("the budget", () => {
  it("is what is left of an iPhone tab once the page itself is in it", () => {
    expect(deviceBudgetMb("phone-ios")).toBe(780);
  });

  it("is measured on an Android that says how much it has, and 1.5 GB on one that will not", () => {
    expect(deviceBudgetMb("phone", 4)).toBe(1536);
    expect(deviceBudgetMb("phone")).toBe(PHONE_DEFAULT_BUDGET_MB);
    // Clamped at both ends: a 1 GB phone is not given 384 MB less than nothing, and `deviceMemory`
    // caps at 8, so a flagship Android is not read as a laptop.
    expect(deviceBudgetMb("phone", 0.5)).toBe(PHONE_BUDGET_MIN_MB);
    expect(deviceBudgetMb("phone", 8)).toBe(PHONE_BUDGET_MAX_MB);
  });

  it("is unlimited on a computer, where the GPU's own error is the honest gate", () => {
    expect(deviceBudgetMb("desktop")).toBe(Number.POSITIVE_INFINITY);
    expect(fitsBudget(9000, "desktop")).toBe(true);
  });

  it("lets a peak nobody has measured through rather than inventing one", () => {
    expect(fitsBudget(0, "phone-ios")).toBe(true);
    expect(fitsBudget(Number.NaN, "phone-ios")).toBe(true);
  });

  it("answers the whole question from a navigator in one call", () => {
    expect(fitsThisDevice(500, IPHONE)).toBe(true);
    expect(fitsThisDevice(1000, IPHONE)).toBe(false);
    expect(fitsThisDevice(1000, ANDROID)).toBe(true);
  });
});

describe("what a row costs at its peak", () => {
  it("doubles an ONNX row's weights, because the graph exists twice while the session is made", () => {
    expect(qwen).toBeTruthy();
    // 666 085 872 bytes of q4f16 → 1332 MB, against a `vramMb` estimate of 1500: the larger wins.
    expect(peakMemoryMb(qwen!)).toBe(1500);
    const lean = { ...qwen!, vramMb: 700 };
    expect(peakMemoryMb(lean)).toBe(1332);
  });

  it("takes a LiteRT row's own vramMb, which already counts its working set", () => {
    const litert = rows.find((r) => r.runtime !== "transformers" && r.vramMb > 0);
    expect(litert).toBeTruthy();
    expect(peakMemoryMb(litert!)).toBe(litert!.vramMb);
  });

  it("answers zero for a row with no numbers at all, which `fitsBudget` reads as no claim", () => {
    expect(peakMemoryMb({ ...qwen!, vramMb: 0, sizeBytes: 0, bytes: undefined } as never)).toBe(0);
  });
});

/**
 * WHAT AN iPHONE IS OFFERED — the question this whole module exists to answer, and the answer moved.
 *
 * On 2026-09-12 it was NOTHING, and that was correct: the only row `hosts` offered a phone was the
 * ONNX Qwen3.5 at 1.5 GB of peak against a 780 MB budget, and web-llm's rows were not in the picker.
 * On 2026-09-13 three libraries were compiled for a phone and web-llm's rows joined the list, so the
 * answer became four rows and a default — and by the end of that day THREE rows and a default, once
 * the libraries were recompiled at a window wide enough to hold a turn and the one borrowed library
 * that could not be widened dropped out. Both halves are pinned here — what fits, and what is handed
 * to somebody who has not chosen.
 *
 */
describe("what an iPhone is offered", () => {
  // `Qwen3-0.6B-q4f16_1-MLC-phone` left the list in the second round of 2026-09-13: its library is
  // RiverRider's and exists only at a 1,024-token window, which cannot hold one turn of this app,
  // and there is no 0.6B build of our own to widen. What is left is the three libraries this repo
  // compiled, at 4,096 / 2,048 / 4,096.
  const IOS_ROWS = [
    "Qwen3.5-0.8B-q4f16_1-MLC-phone",
    "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone",
    "SmolLM2-360M-Instruct-q4f16_1-MLC-phone",
  ];

  it("is the compiled phone rows, every one of them web-llm's", () => {
    const offered = rowsForHost(rows, "browser-phone", "phone-ios", undefined, true);
    expect(offered.map((r) => r.id)).toEqual(IOS_ROWS);
    // The trial is a MARK and not a gate: it passes the memory budget like any other row, and what
    // sets it apart reaches the screen as a note rather than as an absence.
    const llama = rows.find((r) => r.id === "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone")!;
    expect(llama.hidden).toBeUndefined();
    expect(llama.phoneTrial).toBe(true);
    expect(fitsDevice(llama, "phone-ios")).toBe(true);
    for (const row of offered) {
      expect(row.runtime, row.id).toBe("webllm");
      expect(row.vramMb, row.id).toBeLessThanOrEqual(PHONE_IOS_BUDGET_MB);
    }
  });

  it("starts on Qwen3.5 0.8B (phone) — the catalogue's choice, not the smallest that fits", () => {
    expect(phoneRow(rows, undefined, "phone-ios", undefined, true)?.id).toBe("Qwen3.5-0.8B-q4f16_1-MLC-phone");
    expect(phoneRow(rows, undefined, "phone-ios", undefined, true)!.vramMb).toBe(727);
  });

  it("falls back to the smallest that fits when the named default does not", () => {
    // A 1 GB Android gets `PHONE_BUDGET_MIN_MB`, 384, which the 727 MB default is over. `phoneDefault`
    // is a preference and never a gate, so the old rule answers and the phone still gets a brain.
    expect(phoneRow(rows, undefined, "phone", 1)?.id).toBe("SmolLM2-360M-Instruct-q4f16_1-MLC-phone");
    // `PHONE_BUDGET_MIN_MB` is the floor, so no `deviceMemory` a phone can report gets below it —
    // and 357 is under that floor, which is the real statement: every Android reaching this code has
    // at least one brain, even after the wider window put 117 MB of KV cache on this row. A list that
    // truly held nothing is the `deviceGate` test further down.
    expect(PHONE_BUDGET_MIN_MB).toBeGreaterThan(357);
    expect(phoneRow(rows, undefined, "phone", 0.5)?.id).toBe("SmolLM2-360M-Instruct-q4f16_1-MLC-phone");
  });

  it("still resolves a row the person already named, so nobody boots into nothing", () => {
    // `defaultRow` is asymmetric on purpose: it refuses to CHOOSE one that does not fit and still
    // LOOKS one up. The boot's own gate is what decides whether to build a provider for it.
    expect(defaultRow(rows, "qwen3.5-0.8B-onnx-q4f16", "phone-ios")?.id).toBe("qwen3.5-0.8B-onnx-q4f16");
  });

  it("still refuses the WebLLM fallthrough — 879 MB is over an iPhone's 780", () => {
    // The fallthrough row did not change: it is the DESKTOP Llama at its prebuilt library's figure.
    // What changed is that a phone now has a row of its own rather than only this refusal.
    const row = WEBLLM_CATALOG.find((m) => m.id === WEBLLM_DEFAULT_MODEL_ID);
    expect(row?.vramMb).toBe(879);
    expect(fitsBudget(row!.vramMb, "phone-ios")).toBe(false);
    expect(fitsBudget(row!.vramMb, "phone", 4)).toBe(true);
  });

  it("hands a roomy Android the same default it hands an iPhone", () => {
    // Not the ONNX row, though 1,500 MB fits a 4 GB Android's 1,500 MB budget exactly: `phoneDefault`
    // names the brain a phone starts on and it is the same brain on both platforms.
    expect(phoneRow(rows, undefined, "phone", 4)?.id).toBe("Qwen3.5-0.8B-q4f16_1-MLC-phone");
    // A 2 GB Android is the tightest device that still gets the default: three eighths of 2 GB is
    // 768 MB against the row's 727. The wider window spent 142 MB of that headroom, so this is the
    // assertion that says where the next widening would start costing a device its default brain.
    expect(deviceBudgetMb("phone", 2)).toBe(768);
    expect(phoneRow(rows, undefined, "phone", 2)?.id).toBe("Qwen3.5-0.8B-q4f16_1-MLC-phone");
  });

  it("changes nothing on a computer", () => {
    expect(rowsForHost(rows, "browser-desktop", "desktop", undefined, false).length).toBe(rows.filter((r) => !r.hidden).length);
    // The desktop default is still the smallest row of the LiteRT/ONNX catalogue: web-llm's rows are
    // in the picker but are not candidates for a computer's opening brain. Smallest
    // is Granite 4.0 350M since 2026-09-17; what a first visit actually downloads is `agentRow`'s
    // answer, which is the 1B beside it.
    expect(defaultRow(rows, undefined, "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
    expect(defaultRow(litertOnly, undefined, "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
  });

  it("does not un-hide Gemma 3 to fill the gap", () => {
    const g270 = rows.find((r) => r.id === "gemma3-270m-it-q4_0-web");
    expect(g270?.hidden).toBe(true);
    expect(fitsDevice(g270!, "phone-ios")).toBe(true);
    expect(rowsForHost(rows, "browser-phone", "phone-ios", undefined, true).map((r) => r.id)).toEqual(IOS_ROWS);
  });
});

/**
 * His settings still carried the ONNX Qwen3.5 row from 2026-09-12. The boot asked "does the saved
 * choice fit", got no, and then asked `deviceGate(…) ?? "phone"` — and `deviceGate` answers a
 * question about the DEVICE, which by then was `null`, because the compiled web-llm rows fit an
 * iPhone fine. The `??` turned "nothing is wrong with this device" into a whole-device refusal: no
 * rows, no download button, and a chip still naming the row that caused it.
 *
 * `staleLocalChoice` is the question about the ROW, asked on its own. What the boot does with the
 * answer is replace the choice with the device's default; what is pinned here is that the
 * replacement exists, fits, and leaves the device ungated.
 */
describe("a saved choice this device cannot run", () => {
  it("refuses the ONNX row an iPhone carried, and the phone still gets its web-llm default", () => {
    expect(staleLocalChoice("qwen3.5-0.8B-onnx-q4f16", rows, "phone-ios", undefined, true)).toMatch(/memory/);
    // THE POINT OF THE WHOLE FIX: the replacement is the compiled phone default, not a refusal…
    expect(phoneRow(rows, undefined, "phone-ios", undefined, true)?.id).toBe("Qwen3.5-0.8B-q4f16_1-MLC-phone");
    // …and with a choice that fits, the device is owed no sentence at all.
    expect(deviceGate("phone-ios", undefined, rows)).toBeNull();
    expect(staleLocalChoice("Qwen3.5-0.8B-q4f16_1-MLC-phone", rows, "phone-ios", undefined, true)).toBeNull();
  });

  it("names the other two ways a choice goes stale, and says nothing about a choice that is fine", () => {
    // An id no build carries any more: a provider for it would fetch bytes that are not published.
    expect(staleLocalChoice("a-row-nobody-ships", rows, "desktop")).toMatch(/no longer serves/);
    // The engine gate, on a device with memory to spare: desktop Safari and the ONNX rows.
    expect(staleLocalChoice("qwen3.5-0.8B-onnx-q4f16", rows, "desktop", undefined, true)).toMatch(/engine/);
    expect(staleLocalChoice("qwen3.5-0.8B-onnx-q4f16", rows, "desktop", undefined, false)).toBeNull();
    // And no choice is not a stale choice — a computer that has never picked one is the ordinary case.
    expect(staleLocalChoice(null, rows, "desktop")).toBeNull();
    expect(staleLocalChoice(undefined, rows, "phone-ios", undefined, true)).toBeNull();
  });

  it("leaves a WITHDRAWN row alone when it fits and runs, because somebody is running it", () => {
    // `hidden` is not a reason to replace: the retired-row road of 2026-09-12 shows that person their
    // brain, marked "No longer offered — pick another", rather than swapping it under them.
    const hidden = rows.find((r) => r.id === "gemma3-270m-it-q4_0-web")!;
    expect(hidden.hidden).toBe(true);
    expect(staleLocalChoice(hidden.id, rows, "phone-ios", undefined, true)).toBeNull();
  });
});

describe("the sentence a device is owed", () => {
  /**
   * IT IS OWED NONE ANY MORE, ON EITHER PHONE — and keeping the test is the point of keeping it.
   *
   * "No local brain fits an iPhone's memory yet" was true for one day and is the sentence this round
   * set out to retire. What must not happen is that it comes back silently because a row was hidden
   * or a budget was tightened, so the two devices that used to be owed it are pinned as owed nothing.
   */
  it("says nothing on the phones the compiled rows fit, which is both of them", () => {
    expect(deviceGate("phone-ios", undefined, rows)).toBeNull();
    expect(deviceGate("phone", 2, rows)).toBeNull();
    expect(deviceGate("phone", 4, rows)).toBeNull();
    expect(deviceGate("desktop", 8, rows)).toBeNull();
  });

  /**
   * AND IT IS STILL THERE FOR THE DEVICE THAT REALLY FITS NOTHING. `PHONE_BUDGET_MIN_MB` is 384 and
   * the smallest row is 240, so no real phone hits this today — which is exactly why the branch is
   * exercised with a list rather than left to rot until the day something needs it.
   */
  it("still names the iPhone and the small Android when the list truly holds nothing", () => {
    const tooBig = rows.map((r) => ({ ...r, vramMb: 9000, bytes: undefined, sizeBytes: undefined }) as never);
    expect(deviceGate("phone-ios", undefined, tooBig)).toBe("ios");
    expect(deviceGate("phone", 2, tooBig)).toBe("phone");
    expect(deviceGate("desktop", 8, tooBig)).toBeNull();
  });
});

/**
 * THE WEBKIT GATE (2026-09-13) — one runtime, off on one browser engine.
 *
 * ONNX Runtime Web's WebGPU backend does not release allocations between graph runs on WebKit 26
 * (onnxruntime#26827) and the tab climbs until the OS takes it. That is not a size and not a model
 * property, so it is its own predicate. The user agents below are the real ones.
 */
describe("the WebKit gate", () => {
  const UA = (userAgent: string, platform = "") => ({ navigator: { userAgent, platform } });
  const SAFARI_MAC = UA(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    "MacIntel",
  );
  const CHROME_MAC = UA(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "MacIntel",
  );
  const CHROME_IOS = UA(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1",
    "iPhone",
  );
  const FIREFOX_LINUX = UA("Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0", "Linux x86_64");
  const EDGE_WIN = UA(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
    "Win32",
  );

  it("answers for the browsers a person actually has", () => {
    expect(isWebKitBrowser(SAFARI_MAC)).toBe(true);
    expect(isWebKitBrowser(IPHONE)).toBe(true);
    // Chrome on iOS IS WebKit, whatever its name says — Apple allows no other engine there.
    expect(isWebKitBrowser(CHROME_IOS)).toBe(true);
    // An iPad wearing a Mac's user agent is Safari either way.
    expect(isWebKitBrowser(IPAD_AS_MAC)).toBe(true);
    // Chromium keeps `Safari` in its user agent for compatibility; `Chrome` is what settles it.
    expect(isWebKitBrowser(CHROME_MAC)).toBe(false);
    expect(isWebKitBrowser(EDGE_WIN)).toBe(false);
    expect(isWebKitBrowser(ANDROID)).toBe(false);
    // Firefox says neither word, and its ONNX runtime is fine.
    expect(isWebKitBrowser(FIREFOX_LINUX)).toBe(false);
  });

  it("withdraws the ONNX rows on desktop Safari and leaves everything else", () => {
    const onSafari = rowsForHost(rows, "browser-desktop", "desktop", undefined, true);
    const onChrome = rowsForHost(rows, "browser-desktop", "desktop", undefined, false);
    expect(onSafari.some((r) => r.runtime === "transformers")).toBe(false);
    expect(onChrome.some((r) => r.runtime === "transformers")).toBe(true);
    // Everything that is not ONNX is untouched — the LiteRT rows and the web-llm rows both stand.
    expect(onSafari.map((r) => r.id)).toEqual(onChrome.filter((r) => r.runtime !== "transformers").map((r) => r.id));
    expect(onSafari.some((r) => r.runtime === "webllm")).toBe(true);
    // A LiteRT row names no `runtime` at all — absence has meant `litert` since the field existed.
    expect(onSafari.some((r) => r.runtime === undefined)).toBe(true);
  });

  it("moves a Safari desktop's default off the ONNX row rather than leaving it with none", () => {
    expect(defaultRow(rows, undefined, "desktop", undefined, false)?.id).toBe("granite-4.0-350m-onnx-fp16");
    const safariDefault = defaultRow(rows, undefined, "desktop", undefined, true);
    expect(safariDefault).toBeTruthy();
    expect(safariDefault!.runtime).not.toBe("transformers");
  });

  it("is per row, and says so in one word for the screen", () => {
    expect(runsHere(qwen!, true)).toBe(false);
    expect(runsHere(qwen!, false)).toBe(true);
    const webllmRow = rows.find((r) => r.runtime === "webllm")!;
    expect(runsHere(webllmRow, true)).toBe(true);
    expect(onnxBlockedHere(true)).toBe(true);
    expect(onnxBlockedHere(false)).toBe(false);
  });
});
