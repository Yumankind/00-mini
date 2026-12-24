/**
 * WHERE THE HOUSE SITS — the mapping, the two little state machines, and the
 * one rule about a page the widget stays off.
 *
 * `embed/src/panel/chrome.ts` is the whole of the decision and it is pure, which is the point of it:
 * a corner, a size and a shape are otherwise a thing somebody has to sit in front of a browser to
 * check, and there are five positions times three launchers times three sizes of them. The LIVE pass
 * is still done (it is in the handoff), but what is pinned here is that the attribute a stylesheet
 * rule is written against is the attribute the panel writes.
 *
 * The stylesheet's own half is asserted at the foot of this file: every `data-*` value this mapping
 * can produce has a rule in `MINI_CSS`, and the three size rows carry the five variables. A value
 * that matches no rule is a widget in the top-left corner of somebody else's website.
 */
import { describe, expect, it } from "vitest";
import {
  applyChrome,
  effectiveLauncher,
  hiddenOnPath,
  miniChrome,
  nudgeKey,
  nudgeShows,
  replyDotShows,
} from "../../embed/src/panel/chrome.js";
import {
  MINI_LAUNCHERS,
  MINI_PANELS,
  MINI_POSITIONS,
  MINI_RADII,
  MINI_SIZES,
  MINI_THEMES,
  defaultAppearance,
  type SiteAppearance,
} from "../../embed/src/site-config.js";
import { MINI_CSS } from "../../src/mini/mini-css.js";
import { MINI_FONT_STACK } from "../../embed/src/panel/font.js";

const look = (over: Partial<SiteAppearance> = {}): SiteAppearance => ({ ...defaultAppearance(), ...over });

describe("the appearance, as attributes and variables", () => {
  it("says nothing surprising at the defaults — which is the widget as it always was", () => {
    const { attrs, vars } = miniChrome(defaultAppearance());
    expect(attrs).toEqual({
      "data-pos": "bottom-right",
      "data-launcher": "face-label",
      "data-size": "m",
      "data-radius": "round",
      "data-panel": "floating",
    });
    // No `data-theme`: "auto" IS the stylesheet's own prefers-color-scheme block, and no accent
    // variable, because the mint token is two hexes and only the sheet knows both.
    expect(attrs["data-theme"]).toBeUndefined();
    // `--mini-font` is always there: the chat is Inter, whatever the owner chose.
    expect(vars).toEqual({ "--mini-offset-x": "16px", "--mini-offset-y": "16px", "--mini-font": MINI_FONT_STACK });
  });

  it("writes every choice the owner can make", () => {
    const { attrs, vars } = miniChrome(
      look({
        position: "left-edge",
        launcher: "label",
        size: "l",
        radius: "square",
        panel: "drawer",
        theme: "dark",
        accent: "#5cc8e8",
        offset: { x: 0, y: 48 },
      }),
    );
    expect(attrs).toEqual({
      "data-pos": "left-edge",
      "data-launcher": "label",
      "data-size": "l",
      "data-radius": "square",
      "data-panel": "drawer",
      "data-theme": "dark",
    });
    expect(vars).toEqual({
      "--mini-offset-x": "0px",
      "--mini-offset-y": "48px",
      "--mini-font": MINI_FONT_STACK,
      "--mini-accent": "#5cc8e8",
    });
  });

  it("turns a faceless face launcher into the label, and leaves the owner's answer alone", () => {
    const faceless = look({ launcher: "face", avatar: { kind: "none" } });
    expect(effectiveLauncher(faceless)).toBe("label");
    expect(miniChrome(faceless).attrs["data-launcher"]).toBe("label");
    // The ANSWER is untouched: put a face back and the round button is back with it.
    expect(faceless.launcher).toBe("face");
    expect(effectiveLauncher({ ...faceless, avatar: { kind: "pixel", face: "00" } })).toBe("face");
  });

  it("takes the two that can go away off the element before it writes", () => {
    const node = { attrs: new Map<string, string>(), props: new Map<string, string>() };
    const fake = {
      setAttribute: (k: string, v: string) => void node.attrs.set(k, v),
      removeAttribute: (k: string) => void node.attrs.delete(k),
      style: {
        setProperty: (k: string, v: string) => void node.props.set(k, v),
        removeProperty: (k: string) => void node.props.delete(k),
      },
    } as unknown as HTMLElement;

    applyChrome(fake, miniChrome(look({ theme: "dark", accent: "#f0555f" })));
    expect(node.attrs.get("data-theme")).toBe("dark");
    expect(node.props.get("--mini-accent")).toBe("#f0555f");

    // The wizard's preview repaints on every keystroke: an accent the owner cleared and a theme they
    // put back to "auto" have to go back to the token rather than stick at the last value.
    applyChrome(fake, miniChrome(defaultAppearance()));
    expect(node.attrs.has("data-theme")).toBe(false);
    expect(node.props.has("--mini-accent")).toBe(false);
    expect(node.attrs.get("data-pos")).toBe("bottom-right");
  });
});

describe("the pages it stays off (appearance.hideOn)", () => {
  it("is the triggers' own glob rule, so one screen's answer reads like the other's", () => {
    expect(hiddenOnPath(["/checkout*"], "/checkout")).toBe(true);
    expect(hiddenOnPath(["/checkout*"], "/checkout/payment/card")).toBe(true);
    expect(hiddenOnPath(["/checkout"], "/checkout/payment")).toBe(false);
    expect(hiddenOnPath(["/a", "/b*"], "/b/c")).toBe(true);
    expect(hiddenOnPath([], "/checkout")).toBe(false);
    // A path with a dot in it is that path, not a pattern — `pathMatches` escapes everything but `*`.
    expect(hiddenOnPath(["/a.b"], "/axb")).toBe(false);
  });
});

describe("the nudge, as a rule rather than a timer", () => {
  const nudge = { text: "Need a hand?", afterMs: 4000, once: "session" as const };
  const state = { nudge, elapsedMs: 4000, open: false, dismissed: false, seen: false };

  it("waits for the owner's own delay", () => {
    expect(nudgeShows({ ...state, elapsedMs: 3999 })).toBe(false);
    expect(nudgeShows({ ...state, elapsedMs: 4000 })).toBe(true);
    expect(nudgeShows({ ...state, nudge: { ...nudge, afterMs: 0 }, elapsedMs: 0 })).toBe(true);
  });

  it("is not shown over an open panel, and an open panel is a dismissal", () => {
    expect(nudgeShows({ ...state, open: true })).toBe(false);
    expect(nudgeShows({ ...state, dismissed: true })).toBe(false);
  });

  it("remembers a once-a-visit bubble and forgets an every-page one", () => {
    expect(nudgeShows({ ...state, seen: true })).toBe(false);
    expect(nudgeShows({ ...state, nudge: { ...nudge, once: "always" }, seen: true })).toBe(true);
  });

  it("shows nothing at all when the owner wrote no bubble", () => {
    expect(nudgeShows({ ...state, nudge: undefined })).toBe(false);
    expect(nudgeKey("ia_abc")).toBe("infinite-agent:nudge:ia_abc");
  });
});

describe("the reply dot", () => {
  it("is only ever set on a reply that arrived while the panel was shut", () => {
    expect(replyDotShows({ enabled: true, open: false })).toBe(true);
    expect(replyDotShows({ enabled: true, open: true })).toBe(false);
    expect(replyDotShows({ enabled: false, open: false })).toBe(false);
  });
});

describe("the stylesheet answers every value the mapping can write", () => {
  it("has a rule for each position, launcher, radius and panel", () => {
    for (const position of MINI_POSITIONS) {
      // The five are written as three exact rules plus two shared prefixes/suffixes; both count.
      const exact = MINI_CSS.includes(`[data-pos="${position}"]`);
      const family = position.endsWith("-edge")
        ? MINI_CSS.includes('[data-pos$="-edge"]')
        : MINI_CSS.includes('[data-pos^="bottom-"]');
      expect(exact && family, position).toBe(true);
    }
    for (const launcher of MINI_LAUNCHERS) {
      // `face-label` is the pill exactly as it was and deliberately has no rule of its own.
      if (launcher !== "face-label") expect(MINI_CSS, launcher).toContain(`[data-launcher="${launcher}"]`);
    }
    for (const radius of MINI_RADII) {
      if (radius !== "round") expect(MINI_CSS, radius).toContain(`[data-radius="${radius}"]`);
    }
    for (const panel of MINI_PANELS) {
      if (panel !== "floating") expect(MINI_CSS, panel).toContain(`[data-panel="${panel}"]`);
    }
    for (const theme of MINI_THEMES) {
      if (theme !== "auto") expect(MINI_CSS, theme).toContain(`.mini[data-theme="${theme}"]`);
    }
  });

  it("carries the three sizes as five variables, with `m` as the base of the sheet", () => {
    const row = (size: string): string =>
      MINI_CSS.slice(MINI_CSS.indexOf(`.mini[data-size="${size}"]`)).split("}")[0]!;
    for (const size of MINI_SIZES) {
      if (size === "m") {
        // `m` has NO row: it is the block at the top of the sheet, which is why an element with no
        // data-size at all — the app's own MiniWidget.vue — renders the medium widget it always did.
        expect(MINI_CSS).not.toContain('.mini[data-size="m"]');
        continue;
      }
      for (const name of ["--mini-launcher-size", "--mini-launcher-face", "--mini-panel-w", "--mini-drawer-w", "--mini-type"]) {
        expect(row(size), `${size} ${name}`).toContain(name);
      }
    }
    expect(row("s")).toContain("--mini-launcher-size: 40px");
    expect(row("l")).toContain("--mini-launcher-size: 56px");
    expect(row("s")).toContain("--mini-panel-w: 360px");
    expect(row("l")).toContain("--mini-panel-w: 440px");
    expect(row("s")).toContain("--mini-type: 12px");
    expect(row("l")).toContain("--mini-type: 14px");
    // And the base, which is the medium row and the widget as it shipped.
    expect(MINI_CSS).toContain("--mini-launcher-size: 48px");
    expect(MINI_CSS).toContain("--mini-panel-w: 400px");
    expect(MINI_CSS).toContain("--mini-type: 13px");
  });

  it("never gives .mini a transform, because the pick overlay is a fixed child of it", () => {
    // `feedback/pick.ts` appends a `position: fixed; inset: 0` overlay INTO `.mini`. A transform on
    // the widget would make that overlay the size of the widget instead of the page — so a centred
    // or an edge layout spans its axis and drops pointer events rather than translating itself.
    const spanning = MINI_CSS.slice(MINI_CSS.indexOf('.mini[data-pos^="bottom-"]'), MINI_CSS.indexOf(".mini-nudge {"));
    expect(spanning).not.toContain("transform:");
    expect(spanning).toContain("pointer-events: none");
    expect(spanning).toContain("pointer-events: auto");
  });
});
