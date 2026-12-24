/**
 * `dist/embed/m/reassure.js` — the reassurance after a server error.
 *
 * Fetched by the loader only after the telemetry door ACCEPTED a request to this site that answered 5xx
 * (`journey/reassure-rule.ts`): the bubble by the launcher's face, the card with what happened and what the
 * site's team received, and the optional note sent onto that fault. None of it is in `e.js`, which carries
 * the rule and the call and nothing else. It takes its language from the panel through getters, like
 * `m/chat.js`.
 */

export { reassure } from "../reassure/view.js";
