/**
 * A STRANGER, GIVEN A NAME AND A FACE — and the same one for ever.
 *
 * ── IT IS A FUNCTION OF THE DEVICE ID AND OF NOTHING ELSE ──────────────────────────────────────
 *
 * Not a table, not a counter, not a `Math.random()` cached in IndexedDB. The same device id gives the
 * same name and the same face in this browser, in the owner's OTHER browser, after a reload, after the
 * agent has moved to another machine, and in a test — because the whole thing is `hash(deviceId)` and
 * two lookups. That is what makes it safe to print the name in a sidebar row, in a timeline header, in
 * a toast and in a ⌘K result and have a person believe all four are the same visitor.
 *
 * It is also why nothing is STORED. A stored name is a second truth about a visitor that can drift from
 * the id it was minted for, and a folder full of them is a folder of personal-ish data this app has no
 * reason to keep: the worker's retention takes the conversation, and the name goes with it because
 * there was never anything to take.
 *
 * ── THE NAME IS NOT A CLAIM ABOUT THE PERSON ───────────────────────────────────────────────────
 *
 * "Yuki · k7" is a HANDLE, the way a meeting tool calls a guest "Blue Otter". It is not the visitor's
 * name, it is not derived from anything they typed, and the moment they give a real one the surfaces
 * show that instead (`contactLine`). The two-letter tag is on the row precisely so the handle reads as
 * assigned rather than as known: two visitors who both draw "Yuki" are "Yuki · k7" and "Yuki · 3m",
 * and a row that said only "Yuki" twice would be a row nobody could trust.
 *
 * The list spans as many writing cultures as short Latin-spelled given names allow, because a website's
 * visitors do, and a list of 256 English names would make every stranger on a Portuguese shop read as
 * American. They are all short, all pronounceable and all common enough to be nobody's in particular.
 *
 * ── THE FACE IS A BLOUB, AND ITS COLOURS ARE THE ONES THAT PASS ────────────────────────────────
 *
 * `expression` is always `neutre` — the same rule the pickers took in the Looks round — and the face
 * does not follow the pointer (`VisitorFace.vue` passes `gaze: false`): eight strangers' eyes tracking
 * the mouse across a sidebar is a haunted house, and the agent's own face is the one that is alive.
 */
import type { AvatarBloubShape, BloubChoice } from "../avatars/choice.js";

/** What one device id draws and is called. Pure, stable, and never stored. */
export interface VisitorIdentity {
  deviceId: string;
  /** The given name, alone: "Yuki". */
  name: string;
  /** Two characters off the same hash, so two Yukis are told apart: "k7". */
  tag: string;
  /** What a row prints: "Yuki · k7". */
  label: string;
  /** The face, ready for `AgentFace` / `BloubAvatar`. */
  avatar: BloubChoice;
}

/**
 * THE EIGHT BODIES, as literals rather than as an import of `AVATAR_BLOUB_SHAPES`.
 *
 * The order is what the hash indexes into, so it is part of the promise this module makes: reordering
 * it renames every face on every website at once. `test/visitor.test.ts` pins a handful of device ids
 * to their whole identity for exactly that reason — a list that can be reordered by accident is a list
 * that will be.
 */
export const VISITOR_SHAPES: readonly AvatarBloubShape[] = [
  "circle",
  "pebble",
  "squircle",
  "capsule",
  "triangle",
  "hexagon",
  "cloud",
  "droplet",
];

/**
 * Ratios against `--color-panel`, light `#f4f4f5` then dark `#18181b`:
 *
 *   brun `#8b5e3c` 5.08 / 3.18 · rouge `#e8483f` 3.52 / 4.58 · violet `#8b5cf6` 3.85 / 4.18
 *   rose `#e152b0` 3.17 / 5.09 · 00 coral `#f0555f` 3.10 / 5.21 · 00 slate `#8b8b96` 3.07 / 5.26
 *
 * The other twelve are excluded ON PURPOSE and not because they are ugly: `creme` is 1.05 against the
 * light panel, which is a white ball on a white card, and `encre` is 1.12 against the dark one. The
 * agent's own picker still offers all eighteen — an owner choosing a quiet face for themselves is a
 * decision; dealing one to a stranger the owner never chose is a row they cannot see.
 *
 * Four are upstream's colour IDS and two are this app's accents as HEX, which is exactly what
 * `BLOUB_COLORS` carries for each half and what `resolveBloubColor` reads either way.
 */
export const VISITOR_COLORS: readonly string[] = ["brun", "rouge", "violet", "rose", "#f0555f", "#8b8b96"];

/**
 * 256 SHORT GIVEN NAMES, and the count is not an accident: a byte of the hash indexes straight into it
 * with no modulo and therefore with no bias at all, which is the one thing a test can actually check
 * about a list of names.
 *
 * THE ORDER IS THE PROMISE. Sorting this, deduplicating it or inserting a name in the middle renames
 * every visitor every owner has ever seen. Appending is no better: the list must stay 256 long. If it
 * ever has to change, it changes as a deliberate act with the pinned ids in `test/visitor.test.ts`
 * rewritten in the same commit.
 */
export const VISITOR_NAMES: readonly string[] = [
  "Ana", "Yuki", "Amara", "Mateo", "Noor", "Ravi", "Ines", "Kwame",
  "Lena", "Tomas", "Aiko", "Idris", "Sofia", "Jian", "Zara", "Pedro",
  "Mei", "Omar", "Elif", "Nuno", "Hana", "Kofi", "Liam", "Priya",
  "Rosa", "Tariq", "Ivan", "Naomi", "Diego", "Fatou", "Sven", "Lucia",
  "Kenji", "Amina", "Pablo", "Ingrid", "Rahul", "Maya", "Bilal", "Clara",
  "Hugo", "Sanaa", "Emeka", "Nadia", "Bruno", "Leila", "Arjun", "Elsa",
  "Malik", "Yara", "Rafa", "Anouk", "Thabo", "Mira", "Jonas", "Suri",
  "Karim", "Edda", "Chen", "Rania", "Aziz", "Freya", "Kiran", "Mona",
  "Andre", "Wen", "Sadia", "Petra", "Kaito", "Nia", "Dario", "Alba",
  "Hamid", "Runa", "Obi", "Silvia", "Tenzin", "Vera", "Emir", "Lila",
  "Sami", "Greta", "Rui", "Ayana", "Milos", "Dalia", "Otto", "Sena",
  "Faisal", "Nora", "Tao", "Marta", "Juma", "Iris", "Zane", "Hina",
  "Kaia", "Bashir", "Vito", "Ayla", "Duc", "Elena", "Nnamdi", "Saskia",
  "Reza", "Lotte", "Hiro", "Rita", "Yusuf", "Anja", "Camila", "Nikola",
  "Aditi", "Marek", "Zeynep", "Paulo", "Sora", "Imani", "Lars", "Neha",
  "Ciaran", "Dina", "Boris", "Anais", "Taro", "Selma", "Gabo", "Nour",
  "Esme", "Rashid", "Jae", "Pilar", "Ola", "Dmitri", "Aisha", "Enzo",
  "Kayin", "Tuva", "Rohan", "Blanca", "Sasha", "Mina", "Felipe", "Adja",
  "Konrad", "Layla", "Shen", "Malia", "Bilge", "Alvaro", "Kioko", "Nuri",
  "Teo", "Ifeoma", "Hanne", "Zaid", "Marit", "Ravindra", "Cleo", "Bao",
  "Simone", "Tomiko", "Adnan", "Vesna", "Abeni", "Ilona", "Rami", "Gita",
  "Mikkel", "Signe", "Abel", "Yasmin", "Jussi", "Nadir", "Bea", "Chidi",
  "Elio", "Suki", "Halima", "Pim", "Vasco", "Anouska", "Tariro", "Lior",
  "Kalinda", "Benoit", "Runako", "Mai", "Espen", "Dilara", "Osei", "Vania",
  "Noa", "Kian", "Marisol", "Timo", "Adwoa", "Rafik", "Sanne", "Jiro",
  "Alma", "Bakary", "Tess", "Nikhil", "Zola", "Emin", "Paloma", "Deniz",
  "Hoa", "Stig", "Nila", "Cato", "Irina", "Bode", "Sinta", "Milan",
  "Aya", "Kwabena", "Elvira", "Ruslan", "Thuy", "Pia", "Jamal", "Naia",
  "Renata", "Ximena", "Toma", "Hedda", "Arne", "Lamin", "Sofie", "Dev",
  "Marnie", "Oskar", "Ife", "Carmen", "Yosef", "Nilsa", "Bran", "Sunil",
  "Perla", "Kenta", "Adia", "Uwe", "Talia", "Goran", "Nasrin", "Eli",
  "Sinead", "Katri", "Wanda", "Bassam", "Luana", "Odile", "Tarek", "Isla",
];

// ── The hash ────────────────────────────────────────────────────────────────────────────────────

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/**
 * FNV-1a, 64 bits — SYNCHRONOUS, which is the whole reason it is not SHA-256.
 *
 * `crypto.subtle.digest` is a promise, and a name is wanted inside a `computed` that paints a sidebar
 * row: awaiting a digest per row means either a second store caching the answers or a list that draws
 * blank and then fills in. Nothing here is a security boundary — the device id is already in this
 * app's own memory and the output is a name from a list of 256 — so the only properties that matter
 * are "the same input gives the same output" and "different inputs spread", and a well-mixed
 * non-cryptographic hash gives both for nothing.
 */
export function fnv1a64(text: string): bigint {
  let h = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= BigInt(byte);
    h = (h * FNV_PRIME) & MASK64;
  }
  return h;
}

/**
 * SplitMix64's finaliser, over the FNV answer.
 *
 * FNV-1a mixes into the LOW bits: its top bits barely move for short inputs, so slicing four fields
 * out of one raw FNV hash would give a well-spread name and a colour that was nearly constant. This
 * avalanches every bit into every other one, and then all 64 are equally good to cut up — which is
 * what makes the spread test in `test/visitor.test.ts` pass on every field rather than on the name.
 */
export function avalanche64(input: bigint): bigint {
  let x = input & MASK64;
  x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (x ^ (x >> 31n)) & MASK64;
}

/** The two-character tag's alphabet. Lower case and digits: it sits inside a sentence, not beside one. */
const TAG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * WHICH BITS MEAN WHAT, written down because it is the format of a promise:
 *
 *   bits  0– 7  the name, straight into 256 entries — no modulo, therefore no bias
 *   bits  8–31  the tag, 24 bits into 36 × 36 = 1 296 pairs
 *   bits 32–34  the body, three bits into exactly eight shapes
 *   bits 40–63  the colour, 24 bits into six
 *
 * The two wide slices are 24 bits rather than the 11 and 3 they need, because 2²⁴ mod 1 296 and
 * 2²⁴ mod 6 are both a rounding error while 2¹¹ mod 1 296 is a 60 % bias on half the alphabet.
 */
export function visitorIdentity(deviceId: string): VisitorIdentity {
  const h = avalanche64(fnv1a64(deviceId));
  const name = VISITOR_NAMES[Number(h & 0xffn)];
  const tagBits = Number((h >> 8n) & 0xffffffn);
  const tag = TAG_ALPHABET[tagBits % 36] + TAG_ALPHABET[Math.floor(tagBits / 36) % 36];
  const shape = VISITOR_SHAPES[Number((h >> 32n) & 0x7n)];
  const color = VISITOR_COLORS[Number((h >> 40n) & 0xffffffn) % VISITOR_COLORS.length];
  return {
    deviceId,
    name,
    tag,
    label: `${name} · ${tag}`,
    // `expression` is left OFF rather than set to `neutre`: the Looks round made absent and `neutre`
    // the same thing and made absent the spelling every picker writes (`serialiseAvatarChoice`), so a
    // visitor's face and an owner's neutral face compare equal instead of differing by a field.
    avatar: { kind: "bloub", shape, color },
  };
}
