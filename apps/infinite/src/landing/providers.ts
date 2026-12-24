/**
 * THE PLATFORMS A `<script>` TAG GOES ON — one row each, and where the box is.
 *
 * WHY A DATA FILE AND NOT MARKUP. Two surfaces draw this list — the landing's `#anywhere` band and
 * the demo's *Install on your website* slide-over — and the second one is 420 px of product UI while
 * the first is a full-bleed marketing band. Written twice they would drift, and the drift would be a
 * person reading one menu path on the page that sold them the tag and a different one on the panel
 * that hands it over.
 *
 * ── THE HINTS ARE FETCHED, NOT REMEMBERED ─────────────────────────────────────────────────────────
 *
 * Every `hint` below was read off the platform's OWN help page on 2026-09-12, and the URL is in the
 * comment above the row. A menu path written from memory is a person clicking through a dashboard
 * looking for a screen that was renamed two releases ago — which is worse than no hint, because it
 * reads as knowledge. Where a platform gates custom code behind a paid plan AND SAYS SO ON ITS OWN
 * PAGE, the hint ends with those four words; where the page does not say, this file does not either
 * (Weebly: no plan requirement is stated on any Weebly page found, so none is claimed here).
 *
 * ── THE MARKS ARE FETCHED TOO ─────────────────────────────────────────────────────────────────────
 *
 * The same house rule as `TablerIcon.vue` ("icons are fetched, never written from memory", CLAUDE.md)
 * applies to a brand mark, and harder: a logo drawn from recall is a logo that is subtly WRONG on
 * somebody else's trademark. Every `path` below is copied VERBATIM out of a file downloaded with
 * `curl -L`:
 *
 * - Ten of them from **Simple Icons 16.30.0**, which is **CC0-1.0** (public domain) —
 *   `https://cdn.jsdelivr.net/npm/simple-icons@16.30.0/icons/<slug>.svg`. Filled paths, 24×24.
 * - **Weebly is not in Simple Icons** (checked: absent from 16.30.0 and from every tag back to
 *   1.0.0 — it has never been in that set). Its mark comes from **Font Awesome Free 6.7.2**, whose
 *   icons are **CC BY 4.0**, so the strip carries the credit that licence asks for. Filled, 512×512.
 * - *Any HTML page* is not a brand and gets no brand mark: it is Tabler's own `code` glyph, copied
 *   from `@tabler/icons@3.46.0/icons/outline/code.svg` in this repo's own `node_modules`. It is a
 *   STROKE drawing rather than a filled one, which is what `stroked` says.
 *
 * They are drawn monochrome in `currentColor` at 28 px, never in brand colours — which is both the
 * safer thing to do with somebody else's mark and the reason a strip of eleven logos can sit inside
 * the Websites palette without turning into a sticker sheet.
 */

export interface Provider {
  /** The Simple Icons slug where there is one, and a plain id where there is not. The `key` in both views. */
  slug: string;
  /** The platform, spelled the way the platform spells it. */
  name: string;
  /** One line: the place on that platform where a script tag goes. Read off its own help page. */
  hint: string;
  /** The mark's `d`, verbatim. See the header for where each one came from. */
  path: string;
  /** The mark's own `viewBox`. Simple Icons is 24×24; Font Awesome is 512×512. */
  box: string;
  /** True for a stroked drawing (Tabler) rather than a filled one (Simple Icons, Font Awesome). */
  stroked?: boolean;
  /** The platform's own page says custom code needs a paid plan. Drives nothing but the small note. */
  paid?: boolean;
}

export const PROVIDERS_DISCLAIMER =
  "WordPress, Wix, Squarespace, Shopify, Webflow, Framer, Ghost, HubSpot, Weebly, Joomla and Drupal are trademarks of their respective owners. 00 Mini is not affiliated with, sponsored by or endorsed by any of them.";

/** What CC BY 4.0 asks for in exchange for the one mark that is not public domain. */
export const PROVIDERS_MARKS_CREDIT =
  "Marks from Simple Icons 16.30.0 (CC0 1.0), except Weebly's, from Font Awesome Free 6.7.2 (CC BY 4.0).";

export const PROVIDERS: Provider[] = [
  // https://wordpress.org/documentation/article/custom-html/ — the Custom HTML block, added with the
  // Block Inserter or by typing `/html`. WordPress' own docs note the block sanitises `<script>` for
  // users without `unfiltered_html`, and its forums point at the `wp_footer` hook for scripts, which
  // is what every "header and footer scripts" plugin wraps:
  // https://wordpress.org/plugins/insert-headers-and-footers/
  {
    slug: "wordpress",
    name: "WordPress",
    hint: "A Custom HTML block, or a header-and-footer scripts plugin.",
    box: "0 0 24 24",
    path: "M21.469 6.825c.84 1.537 1.318 3.3 1.318 5.175 0 3.979-2.156 7.456-5.363 9.325l3.295-9.527c.615-1.54.82-2.771.82-3.864 0-.405-.026-.78-.07-1.11m-7.981.105c.647-.03 1.232-.105 1.232-.105.582-.075.514-.93-.067-.899 0 0-1.755.135-2.88.135-1.064 0-2.85-.15-2.85-.15-.585-.03-.661.855-.075.885 0 0 .54.061 1.125.09l1.68 4.605-2.37 7.08L5.354 6.9c.649-.03 1.234-.1 1.234-.1.585-.075.516-.93-.065-.896 0 0-1.746.138-2.874.138-.2 0-.438-.008-.69-.015C4.911 3.15 8.235 1.215 12 1.215c2.809 0 5.365 1.072 7.286 2.833-.046-.003-.091-.009-.141-.009-1.06 0-1.812.923-1.812 1.914 0 .89.513 1.643 1.06 2.531.411.72.89 1.643.89 2.977 0 .915-.354 1.994-.821 3.479l-1.075 3.585-3.9-11.61.001.014zM12 22.784c-1.059 0-2.081-.153-3.048-.437l3.237-9.406 3.315 9.087c.024.053.05.101.078.149-1.12.393-2.325.609-3.582.609M1.211 12c0-1.564.336-3.05.935-4.39L7.29 21.709C3.694 19.96 1.212 16.271 1.211 12M12 0C5.385 0 0 5.385 0 12s5.385 12 12 12 12-5.385 12-12S18.615 0 12 0",
  },
  // https://support.wix.com/en/article/embedding-custom-code-to-your-site — "Go to Settings … click
  // Custom Code in the Development & integrations section … + Add Custom Code", and the same page
  // requires the site to be published WITH A CONNECTED DOMAIN, which is a Premium plan:
  // https://support.wix.com/en/article/wix-premium-plan-pricing
  {
    slug: "wix",
    name: "Wix",
    hint: "Settings → Custom Code → Add Custom Code. Requires a paid plan.",
    box: "0 0 24 24",
    paid: true,
    path: "m0 7.354 2.113 9.292h.801a1.54 1.54 0 0 0 1.506-1.218l1.351-6.34a.171.171 0 0 1 .167-.137c.08 0 .15.058.167.137l1.352 6.34a1.54 1.54 0 0 0 1.506 1.218h.805l2.113-9.292h-.565c-.62 0-1.159.43-1.296 1.035l-1.26 5.545-1.106-5.176a1.76 1.76 0 0 0-2.19-1.324c-.639.176-1.113.716-1.251 1.365l-1.094 5.127-1.26-5.537A1.33 1.33 0 0 0 .563 7.354H0zm13.992 0a.951.951 0 0 0-.951.95v8.342h.635a.952.952 0 0 0 .951-.95V7.353h-.635zm1.778 0 3.158 4.66-3.14 4.632h1.325c.368 0 .712-.181.918-.486l1.756-2.59a.12.12 0 0 1 .197 0l1.754 2.59c.206.305.55.486.918.486h1.326l-3.14-4.632L24 7.354h-1.326c-.368 0-.712.181-.918.486l-1.772 2.617a.12.12 0 0 1-.197 0L18.014 7.84a1.108 1.108 0 0 0-.918-.486H15.77z",
  },
  // https://support.squarespace.com/hc/en-us/articles/205815908-Adding-custom-code-to-your-site —
  // the Code Injection panel's Footer field is "injected before the closing </body> tag on every
  // page", and the panel itself lives at /pages/website-tools/code-injection (Website → Website
  // Tools → Code Injection). The same page: "Core, Plus, Advanced, and some legacy billing plans".
  {
    slug: "squarespace",
    name: "Squarespace",
    hint: "Website → Website Tools → Code Injection → Footer. Requires a paid plan.",
    box: "0 0 24 24",
    paid: true,
    path: "M22.655 8.719c-1.802-1.801-4.726-1.801-6.564 0l-7.351 7.35c-.45.45-.45 1.2 0 1.65.45.449 1.2.449 1.65 0l7.351-7.351c.899-.899 2.362-.899 3.264 0 .9.9.9 2.364 0 3.264l-7.239 7.239c.9.899 2.362.899 3.263 0l5.589-5.589c1.836-1.838 1.836-4.763.037-6.563zm-2.475 2.437c-.451-.45-1.201-.45-1.65 0l-7.354 7.389c-.9.899-2.361.899-3.262 0-.45-.45-1.2-.45-1.65 0s-.45 1.2 0 1.649c1.801 1.801 4.726 1.801 6.564 0l7.351-7.35c.449-.487.449-1.239.001-1.688zm-2.439-7.35c-1.801-1.801-4.726-1.801-6.564 0l-7.351 7.351c-.45.449-.45 1.199 0 1.649s1.2.45 1.65 0l7.395-7.351c.9-.899 2.371-.899 3.27 0 .451.45 1.201.45 1.65 0 .421-.487.421-1.199-.029-1.649h-.021zm-2.475 2.437c-.45-.45-1.2-.45-1.65 0l-7.351 7.389c-.899.9-2.363.9-3.265 0-.9-.899-.9-2.363 0-3.264l7.239-7.239c-.9-.9-2.362-.9-3.263 0L1.35 8.719c-1.8 1.8-1.8 4.725 0 6.563 1.801 1.801 4.725 1.801 6.564 0l7.35-7.351c.451-.488.451-1.238 0-1.688h.002z",
  },
  // https://help.shopify.com/en/manual/online-store/themes/theme-structure/extend/edit-theme-code —
  // "From your Shopify admin, go to Online Store … Click the horizontal menu icon > Edit code", then
  // open `theme.liquid` from the directory. The tag goes above the closing `</body>`.
  {
    slug: "shopify",
    name: "Shopify",
    hint: "Online Store → ⋯ → Edit code → theme.liquid, above </body>.",
    box: "0 0 24 24",
    path: "M15.337 23.979l7.216-1.561s-2.604-17.613-2.625-17.73c-.018-.116-.114-.192-.211-.192s-1.929-.136-1.929-.136-1.275-1.274-1.439-1.411c-.045-.037-.075-.057-.121-.074l-.914 21.104h.023zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01zM11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166z",
  },
  // https://help.webflow.com/hc/en-us/articles/33961357265299-Custom-code-in-head-and-body-tags —
  // "Site settings > Custom code", Footer code, which "appears before the closing </body> tag …
  // applies to your entire site", and "You need a paid Webflow site plan to access custom code".
  // (That article answers 403 to a plain fetch; read through its own indexed text on 2026-09-12.)
  {
    slug: "webflow",
    name: "Webflow",
    hint: "Site settings → Custom code → Footer code. Requires a paid plan.",
    box: "0 0 24 24",
    paid: true,
    path: "m24 4.515-7.658 14.97H9.149l3.205-6.204h-.144C9.566 16.713 5.621 18.973 0 19.485v-6.118s3.596-.213 5.71-2.435H0V4.515h6.417v5.278l.144-.001 2.622-5.277h4.854v5.244h.144l2.72-5.244H24Z",
  },
  // https://www.framer.com/help/articles/how-to-add-custom-code/ — "Open Project Settings … select
  // the Custom Code tab … Add Script … Choose where the code should be placed", End of body. The
  // page states no plan requirement, so neither does this row.
  {
    slug: "framer",
    name: "Framer",
    hint: "Project settings → Custom Code → Add Script → End of body.",
    box: "0 0 24 24",
    path: "M4 0h16v8h-8zM4 8h8l8 8H4zM4 16h8v8z",
  },
  // https://ghost.org/tutorials/use-code-injection-in-ghost/ — Settings → Code Injection, and
  // "Site Footer code is injected before the closing </body> tag".
  {
    slug: "ghost",
    name: "Ghost",
    hint: "Settings → Code injection → Site Footer.",
    box: "0 0 24 24",
    path: "M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm.256 2.313c2.47.005 5.116 2.008 5.898 2.962l.244.3c1.64 1.994 3.569 4.34 3.569 6.966 0 3.719-2.98 5.808-6.158 7.508-1.433.766-2.98 1.508-4.748 1.508-4.543 0-8.366-3.569-8.366-8.112 0-.706.17-1.425.342-2.15.122-.515.244-1.033.307-1.549.548-4.539 2.967-6.795 8.422-7.408a4.29 4.29 0 01.49-.026Z",
  },
  // https://knowledge.hubspot.com/website-and-landing-pages/use-code-snippets-with-hubspot-content —
  // "click the settings icon … navigate to Content > Pages. Click the Choose a domain to edit its
  // settings dropdown", then the Site Footer HTML field (Default settings for all domains covers
  // every HubSpot-hosted page).
  {
    slug: "hubspot",
    name: "HubSpot",
    hint: "Settings → Content → Pages → a domain → Site footer HTML.",
    box: "0 0 24 24",
    path: "M18.164 7.93V5.084a2.198 2.198 0 001.267-1.978v-.067A2.2 2.2 0 0017.238.845h-.067a2.2 2.2 0 00-2.193 2.193v.067a2.196 2.196 0 001.252 1.973l.013.006v2.852a6.22 6.22 0 00-2.969 1.31l.012-.01-7.828-6.095A2.497 2.497 0 104.3 4.656l-.012.006 7.697 5.991a6.176 6.176 0 00-1.038 3.446c0 1.343.425 2.588 1.147 3.607l-.013-.02-2.342 2.343a1.968 1.968 0 00-.58-.095h-.002a2.033 2.033 0 102.033 2.033 1.978 1.978 0 00-.1-.595l.005.014 2.317-2.317a6.247 6.247 0 104.782-11.134l-.036-.005zm-.964 9.378a3.206 3.206 0 113.215-3.207v.002a3.206 3.206 0 01-3.207 3.207z",
  },
  // Weebly's own SEO panel: Settings → SEO → Footer Code, which Weebly's community and Square's
  // help describe as landing "right before the closing body tag of a page"
  // (https://community.squareup.com/t5/Weebly-SEO/Header-and-Footer-Code/td-p/611205). NO plan
  // requirement is stated on any Weebly or Square page found on 2026-09-12, so none is claimed.
  {
    slug: "weebly",
    name: "Weebly",
    hint: "Settings → SEO → Footer Code.",
    // Font Awesome Free 6.7.2, CC BY 4.0 — Simple Icons has never carried a Weebly mark.
    box: "0 0 512 512",
    path: "M425.09 65.83c-39.88 0-73.28 25.73-83.66 64.33-18.16-58.06-65.5-64.33-84.95-64.33-19.78 0-66.8 6.28-85.28 64.33-10.38-38.6-43.45-64.33-83.66-64.33C38.59 65.83 0 99.72 0 143.03c0 28.96 4.18 33.27 77.17 233.48 22.37 60.57 67.77 69.35 92.74 69.35 39.23 0 70.04-19.46 85.93-53.98 15.89 34.83 46.69 54.29 85.93 54.29 24.97 0 70.36-9.1 92.74-69.67 76.55-208.65 77.5-205.58 77.5-227.2.63-48.32-36.01-83.47-86.92-83.47zm26.34 114.81l-65.57 176.44c-7.92 21.49-21.22 37.22-46.24 37.22-23.44 0-37.38-12.41-44.03-33.9l-39.28-117.42h-.95L216.08 360.4c-6.96 21.5-20.9 33.6-44.02 33.6-25.02 0-38.33-15.74-46.24-37.22L60.88 181.55c-5.38-14.83-7.92-23.91-7.92-34.5 0-16.34 15.84-29.36 38.33-29.36 18.69 0 31.99 11.8 36.11 29.05l44.03 139.82h.95l44.66-136.79c6.02-19.67 16.47-32.08 38.96-32.08s32.94 12.11 38.96 32.08l44.66 136.79h.95l44.03-139.82c4.12-17.25 17.42-29.05 36.11-29.05 22.17 0 38.33 13.32 38.33 35.71-.32 7.87-4.12 16.04-7.61 27.24z",
  },
  // https://guide.joomla.org/user-manual/modules/modules-site-modules — "From the Administrator menu
  // select Content → Site Modules … Select the New button", and the core "Custom" module "allows you
  // to create your own Module using a WYSIWYG editor", published to the template's `footer` position.
  {
    slug: "joomla",
    name: "Joomla",
    hint: "Content → Site Modules → New → Custom, in the footer position.",
    box: "0 0 24 24",
    path: "M16.719 14.759L14.22 17.26l-2.37 2.37-.462.466c-1.368 1.365-3.297 1.83-5.047 1.397-.327 1.424-1.604 2.49-3.13 2.49C1.438 23.983 0 22.547 0 20.772c0-1.518 1.055-2.789 2.469-3.123-.446-1.76.016-3.705 1.396-5.08l.179-.18 2.37 2.37-.184.181c-.769.779-.769 2.024 0 2.789.771.78 2.022.78 2.787 0l.465-.465 2.367-2.371 2.502-2.506 2.368 2.372zm.924 6.652c-1.822.563-3.885.12-5.328-1.318l-.18-.185 2.365-2.369.18.184c.771.768 2.018.768 2.787 0 .765-.765.769-2.01-.004-2.781l-.466-.465-2.365-2.37-2.502-2.503 2.37-2.369 2.499 2.505 2.367 2.37.464.464c1.365 1.36 1.846 3.278 1.411 5.021 1.56.224 2.759 1.56 2.759 3.18 0 1.784-1.439 3.21-3.209 3.21-1.545 0-2.851-1.096-3.135-2.565l-.013-.009zM6.975 9.461l2.508-2.505 2.37-2.369.462-.461C13.74 2.7 15.772 2.251 17.58 2.79c.212-1.561 1.555-2.775 3.179-2.775 1.772 0 3.211 1.437 3.211 3.209 0 1.631-1.216 2.978-2.79 3.186.519 1.799.068 3.816-1.35 5.234l-.182.184-2.369-2.369.184-.184c.769-.77.769-2.016 0-2.783-.766-.766-2.011-.768-2.781.003l-.462.461-2.37 2.369-2.505 2.502-2.37-2.366zm-2.653 2.647l-.461-.462C2.43 10.215 1.986 8.17 2.529 6.358 1.1 6.029.03 4.754.03 3.224.03 1.454 1.47.015 3.24.015c1.596 0 2.92 1.166 3.17 2.691 1.73-.405 3.626.065 4.979 1.415l.184.185-2.37 2.37-.183-.181c-.77-.765-2.016-.765-2.785 0-.771.781-.77 2.025-.005 2.79l.465.466 2.37 2.369 2.505 2.505-2.367 2.37-2.51-2.505-2.371-2.37v-.012z",
  },
  // https://www.drupal.org/docs/user_guide/en/block-create-custom.html and
  // https://www.drupal.org/docs/core-modules-and-themes/core-modules/block-module/managing-blocks —
  // a custom block is placed from Structure → Block layout into a region (Footer is a default one).
  // Drupal's own forums are clear that a text format strips `<script>` from a block body, so the
  // hint names the theme template as the other road, which is the one that always works.
  {
    slug: "drupal",
    name: "Drupal",
    hint: "Structure → Block layout → a custom block in Footer, or html.html.twig.",
    box: "0 0 24 24",
    path: "M15.78 5.113C14.09 3.425 12.48 1.815 11.998 0c-.48 1.815-2.09 3.425-3.778 5.113-2.534 2.53-5.405 5.4-5.405 9.702a9.184 9.185 0 1018.368 0c0-4.303-2.871-7.171-5.405-9.702M6.72 16.954c-.563-.019-2.64-3.6 1.215-7.416l2.55 2.788a.218.218 0 01-.016.325c-.61.625-3.204 3.227-3.527 4.126-.066.186-.164.18-.222.177M12 21.677a3.158 3.158 0 01-3.158-3.159 3.291 3.291 0 01.787-2.087c.57-.696 2.37-2.655 2.37-2.655s1.774 1.988 2.367 2.649a3.09 3.09 0 01.792 2.093A3.158 3.158 0 0112 21.677m6.046-5.123c-.068.15-.223.398-.431.405-.371.014-.411-.177-.686-.583-.604-.892-5.864-6.39-6.848-7.455-.866-.935-.122-1.595.223-1.94C10.736 6.547 12 5.285 12 5.285s3.766 3.574 5.336 6.016c1.57 2.443 1.029 4.556.71 5.253",
  },
  // NOT A PLATFORM, and the row that makes the point of the whole strip: there is no integration,
  // there is a script tag. Tabler's `code` glyph, from this repo's own
  // node_modules/@tabler/icons@3.46.0/icons/outline/code.svg — the three `d` values of that file,
  // space-joined into one path (each `M` opens its own subpath, so the drawing is unchanged). The
  // file's first path is the transparent 24×24 hit area, which a 28 px inline mark does not need.
  {
    slug: "any-html",
    name: "Any HTML page",
    hint: "Anywhere in the HTML, before </body>.",
    box: "0 0 24 24",
    stroked: true,
    path: "M7 8l-4 4l4 4 M17 8l4 4l-4 4 M14 4l-4 16",
  },
];
