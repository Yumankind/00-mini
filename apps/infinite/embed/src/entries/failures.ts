/**
 * `m/failures.js` — the request and security-policy half of "more logs", fetched in
 * idle time by the chat loader on a site that asked for the console hook. `journey/failures.ts` says why
 * it can arrive late.
 */
export { failureOptions, installFailureWatch } from "../journey/failures.js";
