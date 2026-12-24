/**
 * THE SHORT SNIPPET'S FILE NAME, READ — without the settings validator (2026-09-25).
 *
 * `site-config.ts` re-exports this; `monitor-entry.ts` (`w.js`) imports it from here so the monitoring
 * loader carries none of the validator.
 */

/** The app-id shape the registry mints (`iaa_` + base32). The worker's own `offerLink` check, verbatim. */
const LOADER_APP_ID = /^iaa_[a-z0-9]{1,48}$/;

/**
 * THE SHORT SNIPPET'S APP ID (website chat phase 2, 2026-09-25), or null.
 *
 * `<script async src="https://mini.0-0.chat/e/iaa_<id>.js"></script>` is what every signed-in client's
 * "Copy snippet" hands a workspace owner. The file
 * name IS the app id: a name that begins with `iaa_` means "a workspace app — read my settings from the
 * registry (carrier 1), at once". There is no `data-site`, no ref and no key on that tag, so there is
 * nothing to register and nothing to decode; a setting changed later binds on the next page load with
 * no re-paste. A name that begins with `ia_` is a ref (a 00 Mini's snippet, or the phase-0 workspace
 * snippet with its `data-site`), and everything about those is unchanged.
 */
export function loaderAppId(fileName: string | null): string | null {
  return fileName && LOADER_APP_ID.test(fileName) ? fileName : null;
}
