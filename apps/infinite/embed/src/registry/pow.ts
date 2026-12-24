/**
 * THE DEVICE CHALLENGE, SOLVED IN THE VISITOR'S BROWSER.
 *
 * The worker hands out `{ salt, difficulty }`; this finds a decimal `nonce` such that
 * `sha256("<salt>:<nonce>")` starts with `difficulty` zero bits. 2^18 hashes at the base difficulty, which
 * a mid-range phone does in about a second.
 *
 * WHERE IT RUNS. In a Web Worker when the page lets us make one (a `blob:` URL, which a strict
 * `worker-src` can forbid), so the page never stutters; otherwise on the page's own thread in slices of
 * a few milliseconds, yielding between them, which costs the page nothing it would notice either.
 *
 * WHY A HAND-WRITTEN SHA-256. `crypto.subtle.digest` is a promise per hash, and a quarter of a million
 * promises is several seconds on a phone. A synchronous single-block SHA-256 over an ASCII string is a
 * few hundred nanoseconds. The input is always one block (a 32-character salt, a colon and at most
 * sixteen digits is under 56 bytes), so this is the one-block case only, and only the first word of the
 * digest is ever looked at, because the difficulty never reaches 32 bits.
 *
 * `powSearch` MUST STAY SELF-CONTAINED: its source text is what the worker thread runs
 * (`Function.prototype.toString`), so it may use nothing but its arguments, its own locals and `Math`.
 */

/**
 * Search `count` nonces from `from`: the first whose digest has `bits` leading zero bits, or -1.
 * Self-contained on purpose (see above).
 */
export function powSearch(salt: string, bits: number, from: number, count: number): number {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const w = new Int32Array(64);
  const prefix = salt + ":";
  for (let n = from; n < from + count; n++) {
    const s = prefix + n;
    const len = s.length;
    w.fill(0, 0, 16);
    for (let i = 0; i < len; i++) w[i >> 2] |= s.charCodeAt(i) << (24 - (i & 3) * 8);
    w[len >> 2] |= 0x80 << (24 - (len & 3) * 8);
    w[15] = len * 8;
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15];
      const b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = 0x6a09e667 | 0;
    let b = 0xbb67ae85 | 0;
    let c = 0x3c6ef372 | 0;
    let d = 0xa54ff53a | 0;
    let e = 0x510e527f | 0;
    let f = 0x9b05688c | 0;
    let g = 0x1f83d9ab | 0;
    let h = 0x5be0cd19 | 0;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    if (Math.clz32((a + 0x6a09e667) | 0) >= bits) return n;
  }
  return -1;
}

export interface PowSolution {
  nonce: string;
  /** Wall-clock milliseconds from start to answer, reported so the worker can tune the difficulty. */
  ms: number;
  inWorker: boolean;
}

/** Nonces per main-thread slice: a few milliseconds of work on a phone. */
const SLICE = 4_000;
/** Give up past this: the challenge itself expires at five minutes, and nobody waits that long. */
const GIVE_UP_MS = 90_000;

/** In a Web Worker from a `blob:` URL, or null when the page will not let us make one. */
function inWorker(salt: string, bits: number): Promise<number> | null {
  if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return null;
  let url = "";
  try {
    const src = `var f=${powSearch.toString()};onmessage=function(e){var d=e.data,n=0,r=-1;while(r<0&&n<4294967295){r=f(d.s,d.b,n,65536);n+=65536}postMessage(r)}`;
    url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const worker = new Worker(url);
    return new Promise<number>((resolve, reject) => {
      const done = (fn: () => void) => {
        worker.terminate();
        URL.revokeObjectURL(url);
        fn();
      };
      worker.onmessage = (e: MessageEvent) => done(() => (typeof e.data === "number" && e.data >= 0 ? resolve(e.data) : reject(new Error("no nonce"))));
      // A `worker-src` that forbids `blob:` lands here, not in the constructor, on most browsers.
      worker.onerror = (e) => {
        e.preventDefault?.();
        done(() => reject(new Error("worker refused")));
      };
      const timer = setTimeout(() => done(() => reject(new Error("timeout"))), GIVE_UP_MS);
      const clear = worker.onmessage;
      worker.onmessage = (e: MessageEvent) => {
        clearTimeout(timer);
        clear?.call(worker, e);
      };
      worker.postMessage({ s: salt, b: bits });
    });
  } catch {
    if (url) URL.revokeObjectURL(url);
    return null;
  }
}

/** On the page's own thread, a slice at a time, yielding between slices. */
async function onPage(salt: string, bits: number, started: number, now: () => number): Promise<number> {
  for (let n = 0; ; n += SLICE) {
    const found = powSearch(salt, bits, n, SLICE);
    if (found >= 0) return found;
    if (now() - started > GIVE_UP_MS) throw new Error("the check took too long");
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Solve one challenge: in a worker thread when one can be made, on the page's own thread otherwise. */
export async function solveChallenge(ch: { salt: string; difficulty: number }, now: () => number = () => Date.now()): Promise<PowSolution> {
  const started = now();
  const threaded = inWorker(ch.salt, ch.difficulty);
  if (threaded) {
    try {
      const nonce = await threaded;
      return { nonce: String(nonce), ms: now() - started, inWorker: true };
    } catch (err) {
      // Refused by the page's policy, or crashed: the page's own thread still has it. A worker that ran
      // out of time is a challenge the page's thread would not finish either.
      if (err instanceof Error && err.message === "timeout") throw new Error("the check took too long");
    }
  }
  const nonce = await onPage(ch.salt, ch.difficulty, started, now);
  return { nonce: String(nonce), ms: now() - started, inWorker: false };
}
