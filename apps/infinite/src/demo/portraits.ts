/**
 * THE EIGHT SITTERS OF STUDIO VELA — the demo website's portfolio, as data.
 *
 * ── THEY ARE REAL PHOTOGRAPHS NOW, UNDER THE UNSPLASH LICENCE ──────────────────────────────────
 *
 * Every one of the eight was checked on its own Unsplash page: standard Unsplash License (never
 * Unsplash+, which is a different grant), no "editorial use only" note, an adult sitter, a plain or
 * soft backdrop. The licence asks for nothing, and we record the photographer anyway — in
 * `public/demo/portraits/CREDITS.md`, in the `credit` field below, and in a line in the shop's own
 * footer. Attribution that nobody can demand is the only kind worth volunteering.
 *
 * ── `name` IS FICTION, `alt` IS FACT, AND THEY MUST NOT BE CONFUSED ────────────────────────────
 *
 * `name` and `caption` are Studio Vela's copy: invented first names for a studio that does not exist,
 * in the photographer's voice. They are NOT claims about the person in the frame, who is a real human
 * being who uploaded a photograph and never agreed to be called Mariana.
 *
 * `alt` therefore describes THE PHOTOGRAPH — what is in it, how it is lit — and never the fiction. A
 * screen-reader user gets the picture; they do not get told a stranger's invented name as if it were
 * theirs. That split is the reason `alt` is its own field rather than built from `name` and `caption`.
 *
 * ── WHY THE WORDS LIVE HERE AND NOT IN THE COMPONENT ───────────────────────────────────────────
 *
 * Exactly the reel's rule (`src/landing/scenes/index.ts`): the picture is one decision and the words
 * beside it are another. There is now ONE `Portrait.vue`, and this list is what makes each of its
 * eight uses different — the grid, the hero, the about page and the reel's Faces scene all read it.
 *
 * ENGLISH, like the rest of the demo shop's own copy: Studio Vela is a fictional business, its website
 * is its own marketing, and what is KEYED on `/demo` is the product UI around it — the bar, the owner
 * view, the customise panel.
 */

/** Where the two files for a sitter live, under `public/`. `slug` is the stem of both. */
export const PORTRAIT_DIR = "/demo/portraits";

/** The intrinsic size of the two derivatives every sitter has, made with `sips` (see CREDITS.md). */
export const PORTRAIT_FULL = { width: 720, height: 900 } as const;
export const PORTRAIT_THUMB = { width: 320, height: 320 } as const;

export interface PortraitCredit {
  /** The photographer, as their own Unsplash page spells it. */
  photographer: string;
  /** The photo's page — where the licence and the byline can be checked, not the image bytes. */
  source: string;
  /** The licence by name, so a reader never has to infer it from the host. */
  licence: string;
}

export interface Portrait {
  /** Stable: it keys the grid, and it is the stem of `<slug>.jpg` and `<slug>-320.jpg`. */
  slug: string;
  /** A fictional first name. Nobody real, and never a surname — this is a portfolio, not a register. */
  name: string;
  /** One line in the photographer's voice, under the picture. Fiction, like the name. */
  caption: string;
  /** What is ACTUALLY in the photograph. Factual, one line, and never the fictional name. */
  alt: string;
  /** Who took it and under what, recorded although the licence does not ask. */
  credit: PortraitCredit;
}

const UNSPLASH = "Unsplash License";

export const PORTRAITS: Portrait[] = [
  {
    slug: "mariana",
    name: "Mariana",
    caption: "One softbox, one reflector, forty minutes.",
    alt: "A smiling woman with dark hair tied up in a loose bun and a small nose ring, in a white T-shirt against a white background.",
    credit: {
      photographer: "Jake Nackos",
      source: "https://unsplash.com/photos/woman-in-white-crew-neck-shirt-smiling-IF9TK5Uy-KI",
      licence: UNSPLASH,
    },
  },
  {
    slug: "idris",
    name: "Idris",
    caption: "He looked past the lens and the picture arrived.",
    alt: "A young man in a dark collarless shirt looking away from the camera, against a plain grey studio backdrop.",
    credit: {
      photographer: "Alex Suprun",
      source: "https://unsplash.com/photos/man-in-black-button-up-shirt-ZHvM3XIOHoE",
      licence: UNSPLASH,
    },
  },
  {
    slug: "yuki",
    name: "Yuki",
    caption: "Two gels on a white wall. The blue was her idea.",
    alt: "A woman with her hair swept back, in a black crew-neck top, lit with blue and pink light against a plain backdrop.",
    credit: {
      photographer: "Aiony Haust",
      source: "https://unsplash.com/photos/woman-wearing-black-crew-neck-shirt-3TLl_97HNJo",
      licence: UNSPLASH,
    },
  },
  {
    slug: "teodora",
    name: "Teodora",
    caption: "Eighty-one years, and she directed the sitting.",
    alt: "A black-and-white close-up of an elderly woman with short white hair, lit from one side against a dark background.",
    credit: {
      photographer: "Mónica Solís",
      source: "https://unsplash.com/photos/close-up-black-and-white-portrait-of-an-elderly-woman-Y9mprsulxiw",
      licence: UNSPLASH,
    },
  },
  {
    slug: "amadou",
    name: "Amadou",
    caption: "He told the joke himself, then had to sit through it.",
    alt: "A man in a dark red t-shirt laughing with his eyes closed, against a charcoal studio backdrop.",
    credit: {
      photographer: "Dorrell Tibbs",
      source: "https://unsplash.com/photos/smiling-man-wearing-brown-t-shirt-UHtIqPrSR_M",
      licence: UNSPLASH,
    },
  },
  {
    slug: "greta",
    name: "Greta",
    caption: "The flowers were hers. We built the light around them.",
    alt: "A woman laughing with her eyes closed, wearing a crown of red flowers, against a warm brown studio backdrop.",
    credit: {
      photographer: "Jessica Felicio",
      source: "https://unsplash.com/photos/smiling-woman-wearing-black-top-YEbFUPYfUlo",
      licence: UNSPLASH,
    },
  },
  {
    slug: "tomas",
    name: "Tomás",
    caption: "He put his hand there himself, so we left it.",
    alt: "A man in a grey turtleneck resting his chin on his hand, against a deep green backdrop.",
    credit: {
      photographer: "McFollis",
      source: "https://unsplash.com/photos/young-man-in-grey-turtleneck-posing-against-green-background-SsS0s6D38OQ",
      licence: UNSPLASH,
    },
  },
  {
    slug: "nour",
    name: "Nour",
    caption: "Grey paper, a good shirt, and no instructions at all.",
    alt: "An older man in a yellow and blue checked shirt looking straight at the camera, against a plain grey-green backdrop.",
    credit: {
      photographer: "Vitaly Gariev",
      source: "https://unsplash.com/photos/an-older-asian-man-wearing-a-plaid-shirt-pWPFsDXgt04",
      licence: UNSPLASH,
    },
  },
];

/** The portrait the home page leads with, by slug — so the hero and the grid cannot disagree. */
export const HERO_PORTRAIT_SLUG = "mariana";

export function portraitBySlug(slug: string): Portrait | null {
  return PORTRAITS.find((p) => p.slug === slug) ?? null;
}

/** The 720 × 900 file. The hero and the grid draw this one. */
export function portraitFullSrc(portrait: Portrait): string {
  return `${PORTRAIT_DIR}/${portrait.slug}.jpg`;
}

/** The 320 × 320 centre crop. Thumbnails and the landing's reel draw this one. */
export function portraitThumbSrc(portrait: Portrait): string {
  return `${PORTRAIT_DIR}/${portrait.slug}-320.jpg`;
}
