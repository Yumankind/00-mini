/**
 * THE CATALOGUE.
 *
 * A catalogue is data, and the failures of data are the boring ones: a row with no name, two rows
 * with the same name (a picker where two entries are indistinguishable), a drawing that is 7 rows
 * because a comma moved. All of those render perfectly and are only wrong to a reader, which is
 * exactly the kind of thing a test should be holding.
 *
 * It used to cover the SVG family's shapes and its rim arithmetic too. That family was removed whole
 *, and so were those describes — a test for a deleted module is not a smaller
 * test, it is a compile error.
 */
import { describe, expect, it } from "vitest";
import {
  AVATAR_CATALOG,
  AVATAR_COLORS,
  AVATAR_FAMILIES,
  PIXEL_AVATARS,
  PIXEL_FACE_CELLS,
  PIXEL_FACE_ROWS,
  SAMPLE_PICTURE_CELLS,
  findAvatar,
  sampleImage,
} from "../src/avatars/catalog.js";
import { imageToCells, isValidCells } from "../src/avatars/pixel.js";
import { PIXEL_FACE_NAMES } from "../src/avatars/choice.js";

describe("the catalogue", () => {
  it("gives every entry a name, and no two the same", () => {
    const names = AVATAR_CATALOG.map((entry) => entry.name);
    for (const name of names) expect(name.trim().length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  });

  it("gives every entry an id, and no two the same", () => {
    const ids = AVATAR_CATALOG.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of AVATAR_CATALOG) expect(findAvatar(entry.id)).toBe(entry);
    expect(findAvatar("nothing-like-this")).toBeUndefined();
  });

  it("draws every pixel entry on a grid this app can render", () => {
    for (const entry of PIXEL_AVATARS) {
      expect(isValidCells(entry.cells), entry.name).toBe(true);
      expect(entry.cells.length, entry.name).toBe(entry.grid);
      expect(entry.note.trim().length, entry.name).toBeGreaterThan(0);
    }
  });

  it("keeps the mark first and lights something in every drawing", () => {
    expect(PIXEL_AVATARS[0].id).toBe("pixel-00");
    for (const entry of PIXEL_AVATARS) {
      expect(entry.cells.join("").includes("#"), entry.name).toBe(true);
    }
  });

  it("has two families and no third", () => {
    // The SVG family is gone. A catalogue that still knew the word would be a picker with a segment
    // nobody can press, which is the regression this line exists to catch.
    expect([...AVATAR_FAMILIES]).toEqual(["pixel", "bloub"]);
    expect(new Set(AVATAR_CATALOG.map((entry) => entry.kind))).toEqual(new Set(["pixel", "bloub"]));
  });

  it("has a drawing for every name a stored choice can carry, and a row for each", () => {
    for (const name of PIXEL_FACE_NAMES) {
      expect(isValidCells(PIXEL_FACE_CELLS[name]), name).toBe(true);
      expect(PIXEL_FACE_CELLS[name].length, name).toBe(8);
    }
    expect(PIXEL_FACE_ROWS.map((row) => row.face)).toEqual([...PIXEL_FACE_NAMES]);
    // Every named row draws the cells its name resolves to — which is what `AgentFace` relies on.
    for (const row of PIXEL_FACE_ROWS) expect(row.cells, row.name).toBe(PIXEL_FACE_CELLS[row.face!]);
    // And only the picture row has no name to store.
    expect(PIXEL_AVATARS.filter((row) => !row.face).map((row) => row.id)).toEqual(["pixel-picture"]);
  });

  it("keeps every base inside the palette DESIGN.md names", () => {
    // Six colours, all hex, all distinct — a palette with a duplicate is a picker with a dead row.
    expect(AVATAR_COLORS).toHaveLength(6);
    expect(new Set(AVATAR_COLORS.map((c) => c.hex.toLowerCase())).size).toBe(6);
    expect(AVATAR_COLORS[0].hex).toBe("#4ade9b"); // the phosphor accent itself
  });
});

describe("the sample picture", () => {
  it("is a lit sphere, so there is a silhouette to reduce", () => {
    const image = sampleImage(64);
    expect(image.width).toBe(64);
    expect(image.data.length).toBe(64 * 64 * 4);
    // The centre is bright and a corner is not: that difference IS the picture.
    const at = (x: number, y: number) => image.data[(y * 64 + x) * 4];
    expect(at(28, 26)).toBeGreaterThan(at(2, 62) + 60);
  });

  it("reduces to a face that is neither empty nor solid", () => {
    expect(isValidCells(SAMPLE_PICTURE_CELLS)).toBe(true);
    const lit = SAMPLE_PICTURE_CELLS.join("").split("").filter((c) => c === "#").length;
    expect(lit).toBeGreaterThan(6);
    expect(lit).toBeLessThan(58);
  });

  it("is the same face at every size, because it is arithmetic and not a stored blob", () => {
    expect(imageToCells(sampleImage(64), 8)).toEqual(SAMPLE_PICTURE_CELLS);
  });
});
