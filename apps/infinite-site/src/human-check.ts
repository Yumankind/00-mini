/**
 * `/human/` — THE HUMAN CHECK'S FRAME.
 *
 * A linked site's brain door asks a visitor device for one Cloudflare Turnstile pass before its first
 * spend. A Turnstile key answers only on the hostnames it lists, and the embed runs on every customer's
 * own domain, so the widget runs HERE, on the embed's own origin, in a frame the panel opens
 * (`apps/infinite/embed/src/visitor/ui.ts::runHumanCheck`), and the token is posted to that parent.
 * The worker's `siteverify` then checks the token was solved on this hostname.
 *
 * Served by this Worker rather than as a file, for two reasons: the asset layer would give an `.html`
 * the app shell's isolation headers (`Cross-Origin-Embedder-Policy` would block Turnstile's own frame),
 * and the page must be framable by any site. No storage, no cookies of ours, one script: Turnstile's.
 *
 * The site key comes in `?k=` and is only accepted in Turnstile's shape; the page says nothing and posts
 * `00mini.human.error` for anything else. The parent checks the message's origin and source.
 */

export const HUMAN_PATH = "/human/";

export function humanCheckPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>A quick check</title>
<style>html,body{margin:0;background:transparent;min-height:70px;display:flex;align-items:center;justify-content:center;font:13px system-ui,sans-serif}</style>
<script>
function send(msg){try{parent.postMessage(msg,"*")}catch(e){}}
function ready(){
  var k=new URLSearchParams(location.search).get("k")||"";
  if(!/^[A-Za-z0-9_-]{4,100}$/.test(k)){send({type:"00mini.human.error"});return}
  turnstile.render("#w",{sitekey:k,appearance:"interaction-only",
    callback:function(t){send({type:"00mini.human",token:t})},
    "error-callback":function(){send({type:"00mini.human.error"})},
    "expired-callback":function(){send({type:"00mini.human.error"})}});
}
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=ready&render=explicit" async defer></script>
</head>
<body><div id="w"></div></body>
</html>
`;
}

/** The headers: framable anywhere, never isolated, short-lived at the edge, and never indexed. */
export function humanCheckHeaders(): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=300",
    "cross-origin-resource-policy": "cross-origin",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
  };
}
