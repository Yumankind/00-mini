import { defineConfig, type UserConfig } from "vitest/config";
import vue from "@vitejs/plugin-vue";

/**
 * TWO VITES, ONE WORKSPACE — and this cast is the whole of the damage.
 *
 * `vitest/config` (vitest 2.1.9) re-exports vite 5's `defineConfig` and therefore vite 5's `Plugin`;
 * `@vitejs/plugin-vue` in this workspace is built against vite 6. The two `Plugin` types have the
 * same shape and different identities, so the compiler refuses a plugin that runs perfectly well —
 * at RUNTIME there is one vite, and it is the one vitest loads. Casting the plugin rather than the
 * whole config keeps the rest of this file type-checked.
 */
type VitestPlugin = NonNullable<UserConfig["plugins"]>[number];

// Node environment on purpose: browser-only APIs (OPFS, WebGPU, WebAuthn) sit behind adapters, and the
// tests run against the in-memory adapters plus what Node 24 shares with browsers (WebCrypto,
// CompressionStream, TextEncoder, structuredClone). The day a test needs a document is the day it has
// stopped testing the runtime. Same runner version as apps/00d and web-vue.
export default defineConfig({
  plugins: [vue() as unknown as VitestPlugin],
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    // VITE_INFINITE_API_BASE is pinned EMPTY (2026-09-23). A developer's gitignored `.env.local` points
    // it at the production registry for local runs, and Vite loads that file in test mode too, so five
    // tests about "the build still points at the placeholder" failed on exactly the machine that has
    // one. The suite describes the shipped default; a developer's local target must not change it.
    env: { TZ: "UTC", VITE_INFINITE_API_BASE: "" },
    coverage: {
      enabled: process.env.COVERAGE === "1",
      provider: "v8",
      include: ["src/**/*.ts", "embed/src/**/*.ts"],
      reporter: ["text-summary"],
      thresholds: { statements: 73, branches: 81, functions: 78, lines: 73 },
    },
  },
});
