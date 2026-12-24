/**
 * THE WORDS AND THE PICTURE ON `ShopFrame.vue` — Studio Vela's home page, written out.
 *
 * Written out rather than imported from `src/demo/`: importing the demo's page table or its portraits
 * would move the demo's data into the landing chunk for a 30 px headline. `test/landing-web-scenes.test.ts`
 * pins each string against `src/demo/StudioVela.vue` and `src/demo/pages.ts`, so they cannot drift.
 */

/** The same face the demo's home page leads with (`src/demo/portraits.ts`, Unsplash License). */
export const SHOP_SHOT = "/demo/portraits/mariana-320.jpg";
/** Studio Vela's own navigation, in its order (`src/demo/pages.ts` `DEMO_ROUTES`, minus the home link). */
export const SHOP_NAV = ["Portfolio", "Sessions", "About", "FAQ", "Book"] as const;
/** The demo home page's headline (`StudioVela.vue`, `.vela-display`). */
export const SHOP_HEADLINE = "One room, north light, and forty minutes of your time.";
/** The line the Corner scene lights: the answer came from it. */
export const SHOP_SOURCE_LINE = "Family sittings run 90 minutes.";
/** The home page's call (`StudioVela.vue`, `.vela-cta`). */
export const SHOP_CTA = "Book a sitting";
