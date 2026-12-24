/**
 * THE SEAM BETWEEN 00 AND THE VENDORED ENGINE.
 *
 * The engine itself is covered by its own suite, ported unchanged
 * (`avatars-bloub-{engine,shape,face,expressions,skins,cycles,gaze}.test.ts`, 111 cases). What those
 * cannot see is the translation: this app says `busy`, upstream says `orbit`; this app says `pebble`,
 * upstream says `galet`; this app has six accent colours upstream never heard of. Every one of those
 * mappings is a table, and a table's failures are the quiet ones — a shape id that silently becomes
 * the circle, two catalogue rows with the same name, a state that maps to nothing and renders the
 * last frame forever.
 *
 * The clock is here too, for the same reason `avatars-pointer.test.ts` exists: sixty-four avatars
 * must be one `requestAnimationFrame` loop, and that is invisible in a screenshot and audible in a
 * fan.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  BLOUB_EXPRESSION_LABELS,
  BLOUB_INK,
  BLOUB_SHAPES,
  BLOUB_SHAPE_NAME_BY_ID,
  BLOUB_STATE_MAP,
  asBloubState,
  bloubPoseFor,
  pointerLook,
  resolveBloubColor,
  resolveBloubExpression,
  resolveBloubShape,
} from "../src/avatars/bloub/bloub.js";
import {
  COLORS,
  EXPRESSIONS,
  EXPRESSION_BY_ID,
  POSES,
  SEQUENCE,
  SHAPES,
  SHAPE_BY_ID,
  STATE_BY_ID,
} from "../src/avatars/bloub/engine/index.js";
import {
  AVATAR_CATALOG,
  AVATAR_COLORS,
  AVATAR_FAMILIES,
  BLOUB_AVATARS,
  BLOUB_COLORS,
  BLOUB_COLOR_BY_ID,
  BLOUB_GRID_COLORS,
  BLOUB_GRID_COLOR_IDS,
  familyOf,
} from "../src/avatars/catalog.js";
import { MAX_DELTA, clockNow, resetClock, subscribeToClock, type ClockHost } from "../src/avatars/bloub/ticker.js";
import { isHexColor } from "../src/avatars/choice.js";

describe("the shapes", () => {
  it("maps all eight English names onto a real engine shape", () => {
    expect(BLOUB_SHAPES).toHaveLength(8);
    expect(SHAPES).toHaveLength(8);
    for (const name of BLOUB_SHAPES) {
      const id = resolveBloubShape(name);
      expect(SHAPE_BY_ID.get(id), name).toBeDefined();
      // Round trip: the caption can get back to the word it started from.
      expect(BLOUB_SHAPE_NAME_BY_ID[id]).toBe(name);
    }
    // Eight distinct bodies, not the circle eight times — the failure a fallback would hide.
    expect(new Set(BLOUB_SHAPES.map(resolveBloubShape)).size).toBe(8);
  });

  it("accepts upstream's own ids as well, because a stored value carries those", () => {
    expect(resolveBloubShape("galet")).toBe("galet");
    expect(resolveBloubShape("pebble")).toBe("galet");
    expect(resolveBloubShape("hexagon")).toBe("hexagone");
    expect(resolveBloubShape("hexagone")).toBe("hexagone");
  });

  it("falls back to the circle rather than to an invisible avatar", () => {
    expect(resolveBloubShape("nonsense")).toBe("cercle");
    expect(resolveBloubShape(undefined)).toBe("cercle");
    expect(resolveBloubShape("")).toBe("cercle");
  });
});

describe("the expressions", () => {
  it("labels all sixteen, distinctly, and resolves both spellings", () => {
    expect(EXPRESSIONS).toHaveLength(16);
    const labels = EXPRESSIONS.map((e) => BLOUB_EXPRESSION_LABELS[e.id]);
    for (const label of labels) expect(label?.trim().length ?? 0).toBeGreaterThan(0);
    expect(new Set(labels).size).toBe(16);
    for (const e of EXPRESSIONS) {
      expect(resolveBloubExpression(e.id)).toBe(e.id);
      expect(resolveBloubExpression(BLOUB_EXPRESSION_LABELS[e.id])).toBe(e.id);
    }
  });

  it("falls back to neutral", () => {
    expect(resolveBloubExpression("grumpy")).toBe("neutre");
    expect(resolveBloubExpression(undefined)).toBe("neutre");
  });
});

describe("the colours", () => {
  it("takes a hex straight through and an id to its hex", () => {
    expect(resolveBloubColor("#4ade9b")).toBe("#4ade9b");
    expect(resolveBloubColor("encre")).toBe(BLOUB_INK);
    expect(resolveBloubColor("vert")).toBe("#3ecf8e");
  });

  it("answers with the ink rather than with nothing", () => {
    expect(resolveBloubColor("chartreuse")).toBe(BLOUB_INK);
    expect(resolveBloubColor(undefined)).toBe(BLOUB_INK);
    expect(BLOUB_INK).toBe("#0a0a0c");
  });

  it("is eighteen: upstream's twelve, then this app's six", () => {
    expect(BLOUB_COLORS).toHaveLength(COLORS.length + AVATAR_COLORS.length);
    expect(BLOUB_COLORS.filter((c) => c.from === "bloub")).toHaveLength(12);
    expect(BLOUB_COLORS.filter((c) => c.from === "00")).toHaveLength(6);
    for (const c of BLOUB_COLORS) expect(isHexColor(c.hex), c.id).toBe(true);
  });

  it("keeps the two Ambers apart, which is the whole reason for the 00 prefix", () => {
    // #f0b429 is upstream's `ambre`; #ecc36b is this app's. Same English word, two yellows.
    expect(BLOUB_COLOR_BY_ID.get("ambre")?.name).toBe("Amber");
    expect(BLOUB_COLOR_BY_ID.get("00-amber")?.name).toBe("00 Amber");
    expect(BLOUB_COLOR_BY_ID.get("ambre")?.hex).not.toBe(BLOUB_COLOR_BY_ID.get("00-amber")?.hex);
    expect(new Set(BLOUB_COLORS.map((c) => c.name)).size).toBe(BLOUB_COLORS.length);
    expect(new Set(BLOUB_COLORS.map((c) => c.id)).size).toBe(BLOUB_COLORS.length);
  });

  it("draws the grid in the ink, the mint and four bases — every one of them a real row", () => {
    expect(BLOUB_GRID_COLORS).toHaveLength(6);
    for (const [i, id] of BLOUB_GRID_COLOR_IDS.entries()) {
      expect(BLOUB_GRID_COLORS[i], id).toBeDefined();
      expect(BLOUB_GRID_COLORS[i].id).toBe(id);
    }
    expect(BLOUB_GRID_COLORS[0].hex).toBe(BLOUB_INK);
    expect(BLOUB_GRID_COLORS[1].hex).toBe("#4ade9b"); // the phosphor accent itself
  });
});

describe("the four states, on the fifteen", () => {
  it("maps every one of ours onto a state the engine actually has", () => {
    for (const [ours, mapped] of Object.entries(BLOUB_STATE_MAP)) {
      expect(STATE_BY_ID.get(mapped.state), ours).toBeDefined();
      if (mapped.expression) expect(EXPRESSION_BY_ID.get(mapped.expression), ours).toBeDefined();
    }
  });

  it("lets the chosen rest expression through on idle and nowhere else", () => {
    // `idle` is the only state carrying `baseFace`, so it is the only one whose face is the caller's.
    expect(bloubPoseFor("idle", "hilare")).toEqual({ state: "idle", expression: "hilare" });
    expect(bloubPoseFor("idle", "laughing")).toEqual({ state: "idle", expression: "hilare" });
    expect(bloubPoseFor("think", "hilare").expression).toBe("curieux");
    expect(bloubPoseFor("error", "hilare").expression).toBe("triste");
    // A face that keeps grinning through an error is the bug the table exists to prevent.
    expect(bloubPoseFor("error", "hilare").state).toBe("idle");
  });

  it("puts busy on the orbit, which is the one that loops and has no face to steer", () => {
    expect(bloubPoseFor("busy", "neutre").state).toBe("orbit");
    expect(STATE_BY_ID.get("orbit")?.baseFace).toBe(false);
    expect(STATE_BY_ID.get("idle")?.baseFace).toBe(true);
    expect(STATE_BY_ID.get("idle")?.baseBody).toBe(true);
  });

  it("falls back to the idle pose for a state nobody defined", () => {
    expect(bloubPoseFor("sideways" as never, undefined).state).toBe("idle");
    expect(bloubPoseFor("idle", "nonsense").expression).toBe("neutre");
  });

  it("recognises an engine state id and refuses anything else", () => {
    expect(asBloubState("comet")).toBe("comet");
    expect(asBloubState("swirl")).toBe("swirl");
    expect(asBloubState("busy")).toBeNull();
    expect(asBloubState(undefined)).toBeNull();
  });

  it("gives the state board a frozen instant for all fourteen", () => {
    expect(SEQUENCE).toHaveLength(14);
    for (const id of SEQUENCE) {
      expect(STATE_BY_ID.get(id), id).toBeDefined();
      expect(POSES[id], id).toBeGreaterThan(0);
    }
  });
});

describe("the gaze, re-centred", () => {
  it("looks straight ahead when the pointer is on the face", () => {
    // Upstream's rule holds the head 26° to the left, at a settings panel this app does not have.
    const look = pointerLook({ nx: 0, ny: 0, tour: 1, pointer: true });
    expect(look.yaw).toBeCloseTo(0, 6);
    expect(look.pitch).toBeCloseTo(10, 6); // PITCH: a shade above the equator, so it reads attentive
    expect(look.mix).toBe(1);
    expect(look.spin).toBe(0);
  });

  it("turns with the pointer, and the two signs are the ones that trip people", () => {
    // Right of the face → looks right. BELOW the face → looks DOWN, though screen y grows downwards
    // and a positive pitch is up: that inversion is why this is a function and not two lines inline.
    expect(pointerLook({ nx: 1, ny: 0, tour: 1, pointer: true }).yaw).toBeCloseTo(16, 6);
    expect(pointerLook({ nx: -1, ny: 0, tour: 1, pointer: true }).yaw).toBeCloseTo(-16, 6);
    expect(pointerLook({ nx: 0, ny: 1, tour: 1, pointer: true }).pitch).toBeCloseTo(-3, 6);
    expect(pointerLook({ nx: 0, ny: -1, tour: 1, pointer: true }).pitch).toBeCloseTo(23, 6);
  });

  it("keeps drifting when there is no pointer, and stops when there is one", () => {
    // With no cursor (keyboard, touch, mouse left the window) the head stays turned but stays ALIVE.
    expect(pointerLook({ nx: 0, ny: 0, tour: 1, pointer: false }).wander).toBe(1);
    expect(pointerLook({ nx: 0, ny: 0, tour: 1, pointer: true }).wander).toBe(0);
  });

  it("hands the arrival's spin over untouched, because -360° is the same angle as 0", () => {
    expect(pointerLook({ nx: 0, ny: 0, tour: 0, pointer: true }).spin).toBe(360);
    expect(pointerLook({ nx: 0, ny: 0, tour: 0, pointer: true }).mix).toBe(0);
  });
});

describe("the bloub family in the catalogue", () => {
  it("is eight shapes by six colours, named for both", () => {
    expect(BLOUB_AVATARS).toHaveLength(BLOUB_SHAPES.length * BLOUB_GRID_COLORS.length);
    expect(BLOUB_AVATARS).toHaveLength(48);
    for (const entry of BLOUB_AVATARS) {
      expect(entry.kind).toBe("bloub");
      expect(familyOf(entry)).toBe("bloub");
      expect(BLOUB_SHAPES).toContain(entry.shape);
      expect(entry.name).toContain(entry.colorName);
      expect(entry.name).toContain(entry.shape);
      expect(isHexColor(entry.color), entry.name).toBe(true);
    }
    expect(AVATAR_FAMILIES).toEqual(["pixel", "bloub"]);
  });

  it("names every row once, across the whole catalogue", () => {
    const names = AVATAR_CATALOG.map((e) => e.name);
    expect(new Set(names).size).toBe(names.length);
    const ids = AVATAR_CATALOG.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    // The "· bloub" suffix was there to keep these apart from the SVG family's "Mint circle". That
    // family is gone, and the suffix stays: it is what a stored choice's colour + shape reads as.
    expect(names).toContain("00 Mint circle · bloub");
  });

  it("joins the catalogue rather than replacing it", () => {
    expect(AVATAR_CATALOG.filter((e) => e.kind === "bloub")).toHaveLength(48);
    expect(AVATAR_CATALOG.filter((e) => e.kind === "pixel").length).toBeGreaterThan(0);
  });
});

// ── The shared clock ──────────────────────────────────────────────────────────────────────────────

function fakeHost(): ClockHost & { frames: ((ms: number) => void)[]; run: (ms: number) => void; cancelled: number } {
  const frames: ((ms: number) => void)[] = [];
  const host = {
    frames,
    cancelled: 0,
    requestFrame(cb: (ms: number) => void) {
      frames.push(cb);
      return frames.length;
    },
    cancelFrame() {
      host.cancelled += 1;
    },
    run(ms: number) {
      const pending = frames.splice(0, frames.length);
      for (const cb of pending) cb(ms);
    },
  };
  return host;
}

afterEach(() => resetClock());

describe("the shared clock", () => {
  it("is one loop however many bots join, and stops when the last one leaves", () => {
    const host = fakeHost();
    const seen: number[][] = [[], [], []];
    const stops = seen.map((into, i) => subscribeToClock((t) => into.push(t), i === 0 ? host : undefined));
    // Three subscribers, one scheduled frame: that is the whole point of the module.
    expect(host.frames).toHaveLength(1);
    host.run(0);
    host.run(16);
    expect(seen[0]).toHaveLength(2);
    expect(seen[1]).toHaveLength(2);
    // …and all three read exactly the same instant, or two identical avatars look out of step.
    expect(seen[0][1]).toBe(seen[2][1]);
    stops[0]();
    stops[1]();
    expect(host.cancelled).toBe(0);
    stops[2]();
    expect(host.cancelled).toBe(1);
    // Releasing twice is not a second release.
    stops[2]();
    expect(host.cancelled).toBe(1);
  });

  it("advances in seconds and bounds the delta, so a backgrounded tab does not jump a minute", () => {
    const host = fakeHost();
    subscribeToClock(() => {}, host);
    host.run(0); // the first frame has nothing to measure against, so it advances nothing
    expect(clockNow()).toBe(0);
    host.run(16);
    host.run(32);
    expect(clockNow()).toBeCloseTo(0.032, 6);
    host.run(60_032); // a minute in one frame: the tab was hidden, and rAF was suspended with it
    expect(clockNow()).toBeCloseTo(0.032 + MAX_DELTA, 6);
  });

  it("survives a subscriber leaving from inside its own callback", () => {
    // An avatar unmounting on a route change does exactly this, and splicing the array being walked
    // would skip whoever was standing next to it.
    const host = fakeHost();
    const seen: string[] = [];
    let stopA: (() => void) | null = null;
    stopA = subscribeToClock(() => {
      seen.push("a");
      stopA?.();
    }, host);
    subscribeToClock(() => seen.push("b"));
    host.run(0);
    expect(seen).toEqual(["a", "b"]);
    host.run(16);
    expect(seen).toEqual(["a", "b", "b"]);
  });

  it("does nothing at all when there is no frame source, rather than throwing", () => {
    // Node: no window, no requestAnimationFrame. A component mounted in a test must not explode.
    const stop = subscribeToClock(() => {
      throw new Error("never called");
    });
    stop();
    expect(clockNow()).toBe(0);
  });
});
