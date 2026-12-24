/**
 * THE FACE AS A VALUE — `src/avatars/choice.ts`.
 *
 * Three things are worth a test here and they are all the same kind of thing: a face is written to a
 * file, carried in a bundle, read back by two implementations and validated against input nobody in
 * this repo wrote. So: that the parser refuses everything it does not fully understand, that a choice
 * survives the round trip through JSON byte for byte, and that the shape the MAC engine has been
 * writing into `profile.json` for months reads back as the face it draws.
 *
 * The last one is the one that will break silently if anybody "tidies" the custom pixel shape: the
 * Mac writes `avatar: { rows, colors }` at the top of the object, and wrapping those in a `cells`
 * field would leave both products still working and no longer able to read each other.
 */
import { describe, expect, it } from "vitest";
import {
  AVATAR_BLOUB_SHAPES,
  AVATAR_EXPRESSIONS,
  CUSTOM_FACE_KEY,
  IMAGE_MAX_BYTES,
  IMAGE_MIME_TYPES,
  PIXEL_FACE_NAMES,
  avatarChoiceOrDefault,
  customFaceFromCells,
  customPixelCells,
  defaultAvatarChoice,
  isAvatarColor,
  isAvatarRows,
  contrastRatio,
  eyeColorFor,
  imageDataUrlProblem,
  isHexColor,
  parseAvatarChoice,
  relativeLuminance,
  sameAvatarChoice,
  serialiseAvatarChoice,
  type AvatarChoice,
} from "../src/avatars/choice.js";
import { BLOUB_SHAPES } from "../src/avatars/bloub/bloub.js";
import { EXPRESSIONS } from "../src/avatars/bloub/engine/index.js";
import { IDLE_00 } from "../src/avatars/pixel.js";

/** A Mac profile's avatar, verbatim in shape: two colours keyed by one-character rows. */
const MAC_AVATAR = {
  rows: ["........", "........", "...aa...", "..baab..", "..bbbb..", "b..aa..b", ".a.bb.a.", "........"],
  colors: { a: "#9b8cff", b: "#5cc8e8" },
};

describe("the default", () => {
  it("is the mark, and it is a fresh object every time", () => {
    expect(defaultAvatarChoice()).toEqual({ kind: "pixel", face: "00" });
    expect(defaultAvatarChoice()).not.toBe(defaultAvatarChoice());
  });

  it("is what anything unreadable becomes", () => {
    for (const bad of [null, undefined, 0, "pixel", [], { kind: "svg" }, { kind: "pixel" }, { kind: "pixel", face: "dog" }]) {
      expect(parseAvatarChoice(bad), JSON.stringify(bad)).toBeNull();
      expect(avatarChoiceOrDefault(bad), JSON.stringify(bad)).toEqual({ kind: "pixel", face: "00" });
    }
  });
});

describe("the lists this module keeps of its own", () => {
  /**
   * `choice.ts` writes the eight shapes and the sixteen expressions out as literals rather than
   * importing them, because the embed's `site-config.ts` validates a choice on every page load of
   * every site and importing either would pull the ~50 KB vendored engine into `e.js`. These
   * two assertions are the whole justification for that duplication.
   */
  it("matches the engine's own eight shapes", () => {
    expect([...AVATAR_BLOUB_SHAPES]).toEqual([...BLOUB_SHAPES]);
  });

  it("matches the engine's own sixteen expressions", () => {
    expect([...AVATAR_EXPRESSIONS]).toEqual(EXPRESSIONS.map((e) => e.id));
  });

  it("names five pixel faces, the mark first", () => {
    expect([...PIXEL_FACE_NAMES]).toEqual(["00", "cat", "robot", "ghost", "heart"]);
  });
});

describe("the pixel faces", () => {
  it("reads a named one, and refuses a name it does not have", () => {
    for (const face of PIXEL_FACE_NAMES) {
      expect(parseAvatarChoice({ kind: "pixel", face })).toEqual({ kind: "pixel", face });
    }
    expect(parseAvatarChoice({ kind: "pixel", face: "00 " })).toBeNull();
    expect(parseAvatarChoice({ kind: "pixel", face: 0 })).toBeNull();
  });

  it("carries a named face's cells nowhere: the name IS the value", () => {
    // `customPixelCells` answers null for a named face on purpose — the cells live in `catalog.ts`,
    // which imports this module, and the arrow has to point one way.
    expect(customPixelCells({ kind: "pixel", face: "cat" })).toBeNull();
    expect(serialiseAvatarChoice({ kind: "pixel", face: "cat" })).toEqual({ kind: "pixel", face: "cat" });
  });
});

describe("a face made from a picture", () => {
  it("translates this app's `#` into the Mac's palette spelling", () => {
    const made = customFaceFromCells(IDLE_00);
    expect(made).not.toBeNull();
    expect(made!.rows.every((row) => /^[a.]{8}$/.test(row))).toBe(true);
    expect(made!.colors).toEqual({ [CUSTOM_FACE_KEY]: "#eef1f3" });
    // Same silhouette: every lit cell of the source is a lit cell here and no others.
    expect(made!.rows.map((row) => row.replace(/a/g, "#"))).toEqual(IDLE_00);
  });

  it("takes a colour, and refuses a grid or a colour it cannot store", () => {
    expect(customFaceFromCells(IDLE_00, "#4ade9b")!.colors).toEqual({ a: "#4ade9b" });
    expect(customFaceFromCells(IDLE_00, "mint")).toBeNull();
    expect(customFaceFromCells(["###"])).toBeNull();
    expect(customFaceFromCells(Array(12).fill("............"))).toBeNull();
  });
});

describe("the Mac's own avatar", () => {
  it("reads it with no `kind` at all, because that is how the engine writes it", () => {
    const choice = parseAvatarChoice(MAC_AVATAR);
    expect(choice).toEqual({ kind: "pixel", face: "custom", rows: MAC_AVATAR.rows, colors: MAC_AVATAR.colors });
  });

  it("writes rows and colours back where the Mac looks for them", () => {
    const written = serialiseAvatarChoice(parseAvatarChoice(MAC_AVATAR)!);
    // Top level, not nested: an agent that moves back to a Mac keeps its face.
    expect(written.rows).toEqual(MAC_AVATAR.rows);
    expect(written.colors).toEqual(MAC_AVATAR.colors);
    expect(parseAvatarChoice(written)).toEqual(parseAvatarChoice(MAC_AVATAR));
  });

  it("copies rather than aliases, so editing a choice cannot edit the file it came from", () => {
    const choice = parseAvatarChoice(MAC_AVATAR) as Extract<AvatarChoice, { face: "custom" }>;
    choice.rows[0] = "aaaaaaaa";
    choice.colors.a = "#000000";
    expect(MAC_AVATAR.rows[0]).toBe("........");
    expect(MAC_AVATAR.colors.a).toBe("#9b8cff");
  });

  it("refuses a grid or a palette it could not draw", () => {
    expect(parseAvatarChoice({ ...MAC_AVATAR, rows: MAC_AVATAR.rows.slice(0, 7) })).toBeNull();
    expect(parseAvatarChoice({ ...MAC_AVATAR, rows: ["too long!!", ...MAC_AVATAR.rows.slice(1)] })).toBeNull();
    expect(parseAvatarChoice({ ...MAC_AVATAR, colors: { ab: "#9b8cff" } })).toBeNull();
    expect(parseAvatarChoice({ ...MAC_AVATAR, colors: { a: "rebeccapurple" } })).toBeNull();
    // A row of characters with no colour is still a face — it is drawn in the one lit colour.
    expect(parseAvatarChoice({ rows: MAC_AVATAR.rows, colors: {} })).not.toBeNull();
  });

  it("accepts the same object written the long way, with `kind` and `face`", () => {
    expect(parseAvatarChoice({ kind: "pixel", face: "custom", ...MAC_AVATAR })).toEqual(parseAvatarChoice(MAC_AVATAR));
  });
});

describe("the bloub faces", () => {
  const bloub: AvatarChoice = { kind: "bloub", shape: "pebble", color: "turquoise", expression: "curieux" };

  it("reads a shape, a colour and an expression, and refuses each one it does not know", () => {
    expect(parseAvatarChoice(bloub)).toEqual(bloub);
    expect(parseAvatarChoice({ ...bloub, shape: "banana" })).toBeNull();
    expect(parseAvatarChoice({ ...bloub, color: "chartreuse" })).toBeNull();
    expect(parseAvatarChoice({ ...bloub, expression: "smug" })).toBeNull();
  });

  it("takes a face with no expression at all, which is what every picker now writes", () => {
    const plain = { kind: "bloub", shape: "pebble", color: "turquoise" };
    expect(parseAvatarChoice(plain)).toEqual(plain);
    expect(serialiseAvatarChoice(parseAvatarChoice(plain)!)).toEqual(plain);
  });

  it("normalises an explicit `neutre` away, so the two spellings are one face", () => {
    const plain = { kind: "bloub", shape: "pebble", color: "turquoise" };
    expect(parseAvatarChoice({ ...plain, expression: "neutre" })).toEqual(plain);
    expect(serialiseAvatarChoice({ ...plain, expression: "neutre" } as AvatarChoice)).toEqual(plain);
    expect(sameAvatarChoice({ ...plain, expression: "neutre" } as AvatarChoice, plain as AvatarChoice)).toBe(true);
  });

  it("still keeps a mood that is not the neutral one, because a document may carry one", () => {
    expect(serialiseAvatarChoice(bloub)).toEqual(bloub);
  });

  it("takes a hex as readily as an id, because the palette is two halves", () => {
    // Upstream's twelve have ids the engine resolves; this app's six accents are tokens with none.
    expect(isAvatarColor("encre")).toBe(true);
    expect(isAvatarColor("#4ade9b")).toBe(true);
    expect(isAvatarColor("#4ADE9B")).toBe(true);
    expect(isAvatarColor("#abc")).toBe(true);
    expect(isAvatarColor("mint")).toBe(false);
    expect(isHexColor("#12345")).toBe(false);
    expect(parseAvatarChoice({ ...bloub, color: "#ecc36b" })).toEqual({ ...bloub, color: "#ecc36b" });
  });

  /**
   * A CUSTOM COLOUR is any hex, and it arrives from an `<input type="color">` — which answers in
   * six digits, lower case, always. The parser was already open to it (`isAvatarColor`); what this
   * pins is that a stored one survives the document, since the picker now writes them for real.
   */
  it("takes a colour of the person's own, whatever the picker gave it", () => {
    for (const hex of ["#111111", "#f5f5f5", "#FFFFFF", "#0a0a0c"]) {
      const choice = parseAvatarChoice({ kind: "bloub", shape: "circle", color: hex });
      expect(choice, hex).toEqual({ kind: "bloub", shape: "circle", color: hex });
      expect(parseAvatarChoice(JSON.parse(JSON.stringify(serialiseAvatarChoice(choice!)))), hex).toEqual(choice);
    }
  });
});

/**
 * THE EYES, AGAINST THE FACE — the rule both renderers read (`BloubAvatar.vue` and `bloub-dom.ts`).
 *
 * It exists because a bloub's eyes are holes showing the backing behind the body, and that backing
 * used to be the SURFACE's colour: Ink in dark mode was a black ball with black eyes. The answer must
 * depend on the BODY and on nothing else, or an embed on a stranger's page would have to measure
 * something it cannot see.
 */
describe("eyeColorFor", () => {
  it("is white on a dark face and black on a light one", () => {
    expect(eyeColorFor("#0a0a0c")).toBe("#ffffff"); // upstream's ink
    expect(eyeColorFor("#000000")).toBe("#ffffff");
    expect(eyeColorFor("#111111")).toBe("#ffffff"); // the custom colour of the live check
    expect(eyeColorFor("#8b5e3c")).toBe("#ffffff"); // brown
    expect(eyeColorFor("#ffffff")).toBe("#000000");
    expect(eyeColorFor("#f1efe9")).toBe("#000000"); // cream
    expect(eyeColorFor("#f5f5f5")).toBe("#000000");
    expect(eyeColorFor("#4ade9b")).toBe("#000000"); // the phosphor mint
  });

  it("reads the short and the alpha spellings, and treats nonsense as dark", () => {
    expect(eyeColorFor("#000")).toBe("#ffffff");
    expect(eyeColorFor("#ffffff80")).toBe("#000000");
    expect(eyeColorFor("encre")).toBe("#ffffff");
    expect(eyeColorFor("")).toBe("#ffffff");
  });

  it("never picks the side with less contrast, which is the whole of the rule", () => {
    for (const hex of ["#0a0a0c", "#8b5e3c", "#e8483f", "#f0b429", "#3ecf8e", "#a3a3a3", "#f1efe9", "#5cc8e8"]) {
      const chosen = eyeColorFor(hex);
      const other = chosen === "#ffffff" ? "#000000" : "#ffffff";
      expect(contrastRatio(hex, chosen), hex).toBeGreaterThanOrEqual(contrastRatio(hex, other));
      // WCAG's own flip point never leaves less than 4.5 : 1 on either side of it.
      expect(contrastRatio(hex, chosen), hex).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("agrees with WCAG on the two ends of the scale", () => {
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 6);
  });
});

describe('"none"', () => {
  it("is a face, and it is the only field it carries", () => {
    expect(parseAvatarChoice({ kind: "none" })).toEqual({ kind: "none" });
    // Nothing a caller left on the object rides into a document.
    expect(serialiseAvatarChoice({ kind: "none" } as AvatarChoice)).toEqual({ kind: "none" });
    expect(parseAvatarChoice({ kind: "none", shape: "circle" })).toEqual({ kind: "none" });
  });

  it("draws no pixels", () => {
    expect(customPixelCells({ kind: "none" })).toBeNull();
  });
});

describe("the round trip", () => {
  const every: AvatarChoice[] = [
    { kind: "pixel", face: "00" },
    { kind: "pixel", face: "heart" },
    parseAvatarChoice(MAC_AVATAR)!,
    { kind: "bloub", shape: "cloud", color: "encre" },
    { kind: "bloub", shape: "droplet", color: "#112233", expression: "curieux" },
    { kind: "image", dataUrl: `data:image/webp;base64,${"A".repeat(120)}` },
    { kind: "icon" },
    { kind: "none" },
  ];

  it("survives JSON unchanged, which is what a profile and a site.json both are", () => {
    for (const choice of every) {
      const back = parseAvatarChoice(JSON.parse(JSON.stringify(serialiseAvatarChoice(choice))));
      expect(back, JSON.stringify(choice)).toEqual(choice);
    }
  });

  it("compares by what it draws, not by identity", () => {
    expect(sameAvatarChoice({ kind: "pixel", face: "00" }, defaultAvatarChoice())).toBe(true);
    expect(sameAvatarChoice({ kind: "pixel", face: "00" }, { kind: "pixel", face: "cat" })).toBe(false);
    expect(sameAvatarChoice(every[2]!, parseAvatarChoice(MAC_AVATAR)!)).toBe(true);
  });

  it("says what a grid has to be before it is stored at all", () => {
    expect(isAvatarRows(MAC_AVATAR.rows)).toBe(true);
    expect(isAvatarRows(IDLE_00)).toBe(true);
    // 12 and 16 are grids the GALLERY draws; a stored face is eight, because the Mac's is eight.
    expect(isAvatarRows(Array(12).fill("............"))).toBe(false);
    expect(isAvatarRows("........")).toBe(false);
  });
});

/**
 * THE TWO FAMILIES ADDED ON 2026-09-12 — a real picture, and the standard chat bubble.
 *
 * The picture is the only member of this union that carries BYTES, so it is the only one with a cap,
 * and the cap is the whole of its design: `profile.json` is read on every boot and copied into every
 * bundle. The parser refuses an oversized or wrongly-typed one outright rather than trimming it,
 * because a half-read data URL is a broken `<img>` on somebody else's website.
 */
describe("a picture kept as a picture", () => {
  const ok = `data:image/png;base64,${"A".repeat(200)}`;

  it("reads one back, and writes it as two fields and no more", () => {
    expect(parseAvatarChoice({ kind: "image", dataUrl: ok })).toEqual({ kind: "image", dataUrl: ok });
    expect(serialiseAvatarChoice({ kind: "image", dataUrl: ok })).toEqual({ kind: "image", dataUrl: ok });
  });

  it("takes the three types a canvas makes and refuses everything else", () => {
    for (const mime of IMAGE_MIME_TYPES) {
      expect(imageDataUrlProblem(`data:${mime};base64,${"A".repeat(40)}`), mime).toBeNull();
    }
    // An SVG data URL is a DOCUMENT, with script in it, going into an `<img src>` on a stranger's page.
    expect(imageDataUrlProblem(`data:image/svg+xml;base64,${"A".repeat(40)}`)).toBe("mime");
    expect(imageDataUrlProblem(`data:image/gif;base64,${"A".repeat(40)}`)).toBe("mime");
  });

  it("refuses anything that is not a base64 image data URL at all", () => {
    for (const bad of ["", "https://example.com/me.png", "data:text/plain;base64,AAAA", 42, null, undefined]) {
      expect(imageDataUrlProblem(bad), String(bad)).toBe("shape");
    }
    // The right prefix with the wrong body is still refused — the body is what lands in the attribute.
    expect(imageDataUrlProblem("data:image/png;base64,not base64 at all")).toBe("mime");
  });

  it("refuses one over the cap, rather than storing a photograph in the profile", () => {
    const huge = `data:image/jpeg;base64,${"A".repeat(IMAGE_MAX_BYTES)}`;
    expect(imageDataUrlProblem(huge)).toBe("size");
    expect(parseAvatarChoice({ kind: "image", dataUrl: huge })).toBeNull();
    // …and just under it is fine, so the cap is a cap and not a rounding error.
    const head = "data:image/jpeg;base64,";
    expect(imageDataUrlProblem(head + "A".repeat(IMAGE_MAX_BYTES - head.length))).toBeNull();
  });

  it("refuses a face with no picture in it", () => {
    expect(parseAvatarChoice({ kind: "image" })).toBeNull();
    expect(parseAvatarChoice({ kind: "image", dataUrl: "" })).toBeNull();
  });
});

describe("the standard chat icon", () => {
  it("carries nothing, so nothing beside it is kept", () => {
    expect(parseAvatarChoice({ kind: "icon" })).toEqual({ kind: "icon" });
    expect(parseAvatarChoice({ kind: "icon", colour: "red", dataUrl: "x" })).toEqual({ kind: "icon" });
    expect(serialiseAvatarChoice({ kind: "icon" })).toEqual({ kind: "icon" });
  });

  it("is not the same face as anything else", () => {
    expect(sameAvatarChoice({ kind: "icon" }, { kind: "none" })).toBe(false);
    expect(sameAvatarChoice({ kind: "icon" }, defaultAvatarChoice())).toBe(false);
  });

  it("is a face this build knows, and a misspelling of it is not", () => {
    expect(avatarChoiceOrDefault({ kind: "icon" })).toEqual({ kind: "icon" });
    expect(avatarChoiceOrDefault({ kind: "iconn" })).toEqual(defaultAvatarChoice());
  });
});
