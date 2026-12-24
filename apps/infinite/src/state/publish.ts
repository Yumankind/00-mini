/**
 * THE LIVE PUBLISH DOOR: `registry/publish.ts`'s publisher, bound to this browser's own identity.
 *
 * Everything hard is in `registry/publish.ts` (the manifest, the caps, the order of events, the
 * sentences); everything here is the wiring, and there is deliberately not much of it:
 *
 */
import type { PermissionTier } from "@00/agent-runtime";
import { askPermission } from "./approvals.js";
import { createRegistryClient } from "../registry/client.js";
import { signWithLinkKey } from "../registry/link-key.js";
import { ownRef, readAppMemo } from "../registry/ref.js";
import { createPublisher, type Publisher } from "../registry/publish.js";

export const PUBLISH_TIER: PermissionTier = "high-risk";

/** The name the approvals modal shows and the name of the tool, one word for one capability. */
export const PUBLISH_PERMISSION_NAME = "publish_site";

export const sitePublishDoor: Publisher = createPublisher({
  /**
   * The ref and a signed client, or null. A `killed` app is null as well: the worker answers its
   * routes 404 either way, and the person's next move is the same one the sentence names.
   */
  async open() {
    const memo = await readAppMemo();
    if (!memo?.appId || memo.status === "killed") return null;
    const ref = await ownRef();
    return {
      ref,
      client: createRegistryClient({ appId: memo.appId, ref, sign: (message) => signWithLinkKey(message) }),
    };
  },

  async confirm(request) {
    const decision = await askPermission({
      name: PUBLISH_PERMISSION_NAME,
      tier: PUBLISH_TIER,
      args: {
        question: request.question,
        ...(request.dir ? { folder: request.dir } : {}),
        site: request.slug,
        url: request.url,
        ...(request.files ? { files: request.files, bytes: request.bytes } : {}),
      },
    });
    return decision.allowed;
  },
});
