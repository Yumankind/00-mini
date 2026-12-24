import { afterEach, describe, expect, it, vi } from "vitest";
import { OverblastApiError, call, refusalOf } from "../src/lib/overblast-api";
import { uploadLeaseBundle } from "../src/lib/cloud-lease-api";

/**
 * STORAGE FULL (workspace storage allowance, 2026-09-24): at 100% the worker refuses new writes and
 * uploads with 402 `{error, message, code: "storage_full", usedBytes, allowanceBytes}`. Every screen of
 * the Mini shows an `OverblastApiError`'s message, so the one reader both fetch paths share must make
 * that message the worker's sentence, verbatim, with the code and the numbers beside it.
 */
const SENTENCE = "This workspace's storage is full. Free some space or add storage in the console to upload again.";
const FULL = { error: SENTENCE, message: SENTENCE, code: "storage_full", usedBytes: 2147483648, allowanceBytes: 2147483648 };

afterEach(() => vi.unstubAllGlobals());

describe("refusalOf", () => {
  it("makes the sentence the message, and keeps the code and the whole body", () => {
    const err = refusalOf(FULL, 402);
    expect(err).toBeInstanceOf(OverblastApiError);
    expect(err.message).toBe(SENTENCE);
    expect(err.status).toBe(402);
    expect(err.code).toBe("storage_full");
    expect(err.body).toMatchObject({ usedBytes: 2147483648, allowanceBytes: 2147483648 });
  });

  it("reads `message` when there is no `error`, and says the status only when there is no sentence at all", () => {
    expect(refusalOf({ message: SENTENCE, code: "storage_full" }, 402).message).toBe(SENTENCE);
    expect(refusalOf(null, 502).message).toBe("the worker answered 502");
  });
});

describe("both fetch paths", () => {
  it("call() throws the sentence", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(FULL), { status: 402 }));
    const err = await call("https://relay.test", "/v1/anything", { method: "POST", body: {} }).catch((e) => e);
    expect(err).toMatchObject({ message: SENTENCE, status: 402, code: "storage_full" });
  });

  it("the lease bundle upload throws the sentence, with the body kept", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(FULL), { status: 402 }));
    const err = await uploadLeaseBundle("https://relay.test", "jwt", "cid", "lease-1", new Uint8Array([1])).catch((e) => e);
    expect(err).toMatchObject({ message: SENTENCE, status: 402, code: "storage_full" });
    expect(err.body.allowanceBytes).toBe(2147483648);
  });
});
