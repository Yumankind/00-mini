/**
 * `m/monitor.js` — monitoring without the chat, for a copy of `e.js` that finds its chat switched off
 *. The site Worker normally serves `w.js` to such a site, which carries this statically; the chat
 * loader fetches it only on that path, so a chat site never downloads it.
 */
export { startMonitoring } from "../monitor/run.js";
