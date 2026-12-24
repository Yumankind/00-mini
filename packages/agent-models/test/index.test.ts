/**
 * The public surface, asserted as a list.
 *
 * Every other package in the runtime imports this one through `src/index.ts`; a name that quietly
 * stops being exported is a build break in `agent-runtime`, not here, and this is the cheapest
 * place to catch it.
 */
import { describe, expect, it } from "vitest";
import * as api from "../src/index.js";

const EXPECTED = [
  // errors
  "ProviderError",
  "isSwitchable",
  "isAborted",
  "parseErrorBody",
  "classifyStatus",
  "providerErrorFromResponse",
  "providerErrorFromThrow",
  "contextOverflowOf",
  "contextOverflowSentence",
  "isContextOverflow",
  "throwIfAborted",
  // the AI model region's refusals (2026-09-23): named, never switched
  "REGION_REFUSAL_CODES",
  "regionRefusalOf",
  "isRegionRefusal",
  // sse
  "readSse",
  "sseSplitter",
  "SSE_DONE",
  // pictures (gap B10)
  "IMAGE_MAX_BYTES",
  "IMAGE_MIME_TYPES",
  "IMAGE_FALLBACK_MIME",
  "NO_VISION_REASON",
  "NON_USER_IMAGE_REASON",
  "sniffImageMime",
  "imageTooLarge",
  "fromBase64",
  "decodeImage",
  "imageBase64",
  "imageDataUrl",
  "hasImages",
  "droppedImagesNote",
  "withoutImages",
  "rowVision",
  // the OpenAI-compatible peer
  "OpenAICompatibleProvider",
  "TOOL_RESULT_IMAGE_REASON",
  "parseToolArguments",
  "mapFinishReason",
  "mapUsage",
  "splitFooter",
  // the device key
  "HEADER_APP",
  "HEADER_DEVICE",
  "HEADER_TIMESTAMP",
  "HEADER_SIGNATURE",
  "SPONSOREDTOKENS_ORIGIN",
  "CONNECT_DEVICE_PATH",
  "DEVICE_MESSAGE",
  "DEVICE_KEY_PARAMS",
  "DEVICE_SIGN_PARAMS",
  "requestPath",
  "canonicalRequest",
  "toBase64",
  "toHex",
  "bodyBytes",
  "bodyHashHex",
  "signedHeaders",
  "generateDeviceKeypair",
  "MemoryDeviceKeyStore",
  "IndexedDbDeviceKeyStore",
  // sponsored
  "SPONSOR_FOOTER_LEAD",
  "SPONSOREDTOKENS_API_BASE",
  "SponsoredDeviceTransport",
  "SponsoredPersonTransport",
  "DeviceRegistrationError",
  "registerDevice",
  "sponsoredFooterExtractor",
  "parseSponsorFooter",
  "sponsoredProvider",
  "SPONSORED_BALANCE_HEADERS",
  "asSponsoredPayer",
  "readSponsoredBalance",
  // anthropic and the factories
  "AnthropicProvider",
  "ANTHROPIC_VERSION",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_DEFAULT_MAX_TOKENS",
  "toAnthropicMessages",
  "readAnthropicContent",
  "overblastProvider",
  // the header the Overblast brain pins a region with (2026-09-23)
  "MODEL_REGION_HEADER",
  "byokProvider",
  "BYOK_BASE_URLS",
  // the local brains
  "WebLLMProvider",
  "WEBLLM_VERSION",
  "WEBLLM_CATALOG",
  "WEBLLM_DEFAULT_MODEL_ID",
  "WEBLLM_NATIVE_TOOL_MODEL_IDS",
  "webllmCatalogFor",
  // the phone tier (2026-09-12): the mirror, and the mapping from a row to a web-llm `ModelRecord`
  "WEBLLM_MODEL_BASE_URL",
  "webllmMirrorUrl",
  "webllmModelRecord",
  "webllmModelRecords",
  "webllmModelList",
  // the compiled phone tier (2026-09-13): these rows in the shape the ONE local picker draws
  "webllmLocalRows",
  "supportsNativeTools",
  "LiteRtProvider",
  "LITERT_VERSION",
  "LITERT_NATIVE_TOOLS",
  "LITERT_MODEL_CACHE",
  "LITERT_PART_BYTES",
  "LITERT_DEFAULT_WASM_PATH",
  "LITERT_CATALOG",
  "LITERT_DEFAULT_MODEL_ID",
  "LITERT_MAX_IMAGES",
  "LITERT_UNVERIFIED_ASSETS",
  // MediaPipe's own two console banners, dropped for the length of one compile (2026-09-11, R6)
  "MEDIAPIPE_LOG_BANNERS",
  "isMediaPipeBanner",
  "withoutMediaPipeBanners",
  "GEMMA_TERMS",
  "APACHE_2",
  // the two licences the ONNX text rows brought (2026-09-11)
  "MIT",
  "LLAMA_3_2",
  "litertCatalogFor",
  "litertAssetUrl",
  // the third local brain — Transformers.js on ONNX Runtime Web, the one that sees (2026-09-11)
  "TransformersProvider",
  "TRANSFORMERS_VERSION",
  "TRANSFORMERS_NATIVE_TOOLS",
  "TRANSFORMERS_PROVIDER_ID",
  "TRANSFORMERS_MODEL_CACHE",
  "TRANSFORMERS_CATALOG",
  "TRANSFORMERS_DEFAULT_MODEL_ID",
  "TRANSFORMERS_MAX_IMAGES",
  "TRANSFORMERS_HUB_HOST",
  "TRANSFORMERS_HUB_PATH_TEMPLATE",
  "TRANSFORMERS_MIRROR_PATH_TEMPLATE",
  "ONNX_DEFAULT_WASM_PATH",
  // the memory gate and the streamed download (2026-09-12): what a row's peak costs on this runtime,
  // and the slice `prefetchToCache` writes at a time.
  "ONNX_PEAK_MULTIPLIER",
  "TRANSFORMERS_PART_BYTES",
  "GEMMA_4_E2B_ONNX_FILES",
  "GEMMA_4_E2B_ONNX_PROBE_FILE",
  // the five rows of 2026-09-11, each with the files its own q4f16 load fetches
  "QWEN3_5_0_8B_ONNX_FILES",
  "QWEN3_5_2B_ONNX_FILES",
  "QWEN3_5_4B_ONNX_FILES",
  "PHI_4_MINI_ONNX_FILES",
  "LLAMA_3_2_3B_ONNX_FILES",
  // the two rows that call a tool natively (2026-09-17)
  "GRANITE_4_1B_ONNX_FILES",
  "GRANITE_4_350M_ONNX_FILES",
  "LOCAL_MODEL_CATALOG",
  "pathTemplateFor",
  "transformersCatalogFor",
  "transformersFileUrl",
  // the visual token budget (2026-09-11, later still) — what made a picture turn usable: the per-row
  // budget, the arithmetic that turns it into pixels, and the one place it can be applied (onto the
  // loaded processor's image half, which is a field and not an argument)
  "GEMMA_4_VISION_BUDGET",
  "QWEN3_5_VISION_BUDGET",
  "applyVisionBudget",
  "visionBudgetPixels",
  "visionBudgetValue",
  "visionTokensForPixels",
  // the mirror's catalogue and the join (contract revision 2026-09-10)
  "parseMirrorCatalog",
  "mergeMirrorCatalog",
  // the shared prompt-based tool fallback and the turn formats
  "fallbackToolPrompt",
  "parseFallbackToolCalls",
  // the NATIVE parser (2026-09-17): a call the model made because its own template asked for one
  "parseTaggedToolCalls",
  // the compact signatures the fallback emits (2026-09-11, the 4096-token regression)
  "toolSignature",
  "FALLBACK_SCHEMAS_MIN_CONTEXT",
  "FALLBACK_DESC_MAX",
  "FALLBACK_ARGS_SHOWN",
  "GEMMA_MARKERS",
  // the three families the ONNX rows' own templates speak, read for the CUT (2026-09-11)
  "CHATML_MARKERS",
  "PHI_MARKERS",
  "LLAMA3_MARKERS",
  // IBM Granite 4.0's, for the cut (2026-09-17)
  "GRANITE_MARKERS",
  "FAMILY_MARKERS",
  "turnStops",
  "turnMarkerMaxLength",
  "PROMPT_TEMPLATES",
  "PROMPT_SEGMENT_TEMPLATES",
  "renderPromptSegments",
  // the two turn wordings the ONNX provider shares rather than copies (2026-09-11)
  "toolTurnText",
  "assistantTurnText",
  "TURN_MARKER_MAX_LENGTH",
  "renderPrompt",
  "turnMarkerIndex",
  "stopAtTurnEnd",
  // the model's acknowledgement of the instructions turn, for a family with no system role (2026-09-17)
  "SYSTEM_ACK",
  // the half-written marker at the end of a stopped generation (2026-09-11, the `</start_of_turn>` blocker)
  "stripTurnMarkerTail",
  // the harness gate — one vocabulary with the Mac side, defined in @00/shared (2026-09-11)
  "HOSTS",
  "isHost",
  "DEFAULT_HOSTS",
  "hostsOf",
  "offeredOn",
  // withdrawn, but still resolvable — read by `offeredOn` before `hosts` (2026-09-12)
  "isHiddenModel",
  // what a row can DO, as against what it may be offered (2026-09-17): the tool road it takes, and
  // the one word the picker prints for it
  "toolMode",
  "callsToolsNatively",
  "modelRole",
  // the router
  "ModelRouter",
  "localProviders",
  // class-aware routing
  "providerClasses",
  "classActuallyUsed",
  // vision-aware routing (gap B10, 2026-09-10)
  "providerVision",
  "visionActuallyUsed",
  // the brain that thinks on the person's own Mac
  "RemoteBrainProvider",
  "REMOTE_PROVIDER_ID",
  "REMOTE_MODEL_ID",
  "REMOTE_DEFAULT_LABEL",
  "REMOTE_BUSY",
  "NO_REMOTE_VISION",
  "TOOL_RESULT_HEADER",
  "renderRemotePrompt",
  "remoteErrorCode",
  "isRemoteBusy",
] as const;

describe("the package's public API", () => {
  it("exports every name the other packages import", () => {
    const missing = EXPECTED.filter((name) => !(name in api));
    expect(missing).toEqual([]);
  });

  it("adds nothing to the surface without a decision", () => {
    // `types.ts` is types only, so it contributes no runtime names — the frozen contract is checked
    // by `tsc`, not here.
    expect(Object.keys(api).sort()).toEqual([...EXPECTED].sort());
  });

  it("holds no key, token or secret of the platform's, anywhere in its constants", () => {
    // The browser NEVER holds a platform key. A literal that looks like one would be a
    // catastrophic mistake to ship, so it is asserted rather than trusted.
    for (const [name, value] of Object.entries(api)) {
      if (typeof value !== "string") continue;
      expect(value, `${name} looks like a credential`).not.toMatch(/^(sk-|pk_|ob_live_|Bearer )/);
    }
  });
});
