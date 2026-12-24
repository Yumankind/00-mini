#!/usr/bin/env bash
# Mirror the WebLLM (MLC) model weights and their compiled WebGPU libraries to R2 (dl.0-0.chat),
# streaming each file from its source straight into the bucket AT THE EDGE — the same tool Worker
# (scripts/r2-mirror) and the same conventions as scripts/publish-litert-models.sh, which this is a
# sibling of. Nothing lands on this disk and `wrangler r2 object put`'s 300 MiB ceiling never applies.
#
# WHY THIS EXISTS — THE PHONE TIER, 2026-09-12.
#
# An iPhone Safari tab is killed somewhere between 1.1 and 1.6 GB, and web-llm's PREBUILT libraries
# are compiled with `prefill_chunk_size=1024` — their file names end `_cs1k-webgpu.wasm`, which is
# that number. MLC plans the working buffers from the COMPILED figure and not from what the page asks
# for at runtime, so about 0.6 GB sits beside the weights whatever `overrides` says: that is why
# web-llm lists `Qwen3-0.6B-q4f16_1-MLC` at 1,403 MB when its weights are 0.4 GB, and why a phone
# cannot hold it. A library compiled at `prefill_chunk_size=128` with `context_window_size=1024`
# reserves ~80 MB instead, and the same weights then fit in ~0.5 GB.
#
# RiverRider/blackwindow-mlc-libs (Apache-2.0, Sunstone North Labs LLC) publishes exactly such
# libraries. They are compiled against the same `@mlc-ai/web-runtime` 0.27 that WebLLM 0.2.85 ships,
# and they take the standard `mlc-ai/*-q4f16_1-MLC` weights unchanged — only the library differs.
#
# THE KEY LAYOUT, and the one thing in it that looks odd:
#
#   webllm/<model-id>/resolve/main/<file>   — the weights. web-llm composes every weight URL with its
#                                             own `cleanModelUrl`, which APPENDS `resolve/main/` to
#                                             anything that is not already a Hub resolve URL. So the
#                                             mirror carries the Hub's own shape and a catalogue row
#                                             names the model directory plainly
#                                             (`weightsBase: "Qwen3-0.6B-q4f16_1-MLC"`). The
#                                             alternative was every row spelling the library's quirk
#                                             out itself.
#   webllm/libs/<file>.wasm                 — the compiled WebGPU libraries, flat.
#   webllm/catalog.json                     — what is here, with sizes, sha256s and licences.
#   webllm/LICENSES.md                      — one entry per model and per library, with attribution.
#
# The prefix is a read-only door on the site Worker too (apps/infinite-site/src/index.ts), so a deploy
# may serve the same bytes from its own origin.
#
# Usage:  scripts/publish-webllm-models.sh [--only <substring>] [--dry-run]
#   R2_BUCKET    default 00-downloads          DL_URL  default https://dl.0-0.chat
#
# Run it with bash, never sh. Full runs only — `--only` is for a retry, not for a publish.
set -euo pipefail

R2_BUCKET="${R2_BUCKET:-00-downloads}"
DL_URL="${DL_URL:-https://dl.0-0.chat}"; DL_URL="${DL_URL%/}"
ONLY=""; DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --only) ONLY="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    *) echo "unknown arg $1" >&2; exit 2 ;;
  esac
done

# ── The weights ─────────────────────────────────────────────────────────────────────────────────
#
# repo | commit | file | bytes | sha256 | licence | model-id | hosts
#
# `model-id` is the WEIGHTS directory, which is the repo's own name and what a catalogue row's
# `weightsBase` says; `hosts` is the comma-separated harness list of `Host` in packages/shared, the
# same vocabulary and the same meaning as in the LiteRT script.
#
# THE FILE LIST IS WHAT web-llm ACTUALLY FETCHES, not the whole repo. `mlc-chat-config.json` first,
# then `tensor-cache.json` (0.2.85 reads that name, NOT `ndarray-cache.json` — both are published, they
# are byte-identical in every one of these repos and a future release reading the other name must not
# 404), then the `params_shard_*.bin` it names, then the `tokenizer_files` the config lists. README and
# .gitattributes are left behind: they are not part of a model.
#
# Sizes and sha256s were read from the Hub on 2026-09-12 — the LFS records for the big files, and a
# local hash of the small plain ones, which have no LFS record. The Worker re-verifies on the way
# through, so a stale row fails loudly rather than mirroring the wrong bytes.
#
# LICENCES ARE VERIFIED AT THE BASE MODEL, as the ONNX rows are: none of the three `mlc-ai/*-MLC`
# repos declares a `license:` of its own. `Qwen/Qwen3-0.6B` → apache-2.0, `HuggingFaceTB/SmolLM2-360M-Instruct`
# → apache-2.0, `meta-llama/Llama-3.2-1B-Instruct` → llama3.2 (gated at Meta's repo; the MLC conversion
# is not, and the Community Licence travels with the bytes — the verbatim copies are already published
# beside the LiteRT weights by the sibling script and this catalogue links them there).
WEIGHTS='
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|mlc-chat-config.json|2075|190a51c56b9a07a8d8721266f8e459bcd1b1689bcdff294795cd2bffa203ff2d|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|tensor-cache.json|129391|f4647d617dc869d91fbd7851c65af0a2cf7dd615884ebe3b110013801b65d8c7|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|ndarray-cache.json|129391|f4647d617dc869d91fbd7851c65af0a2cf7dd615884ebe3b110013801b65d8c7|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_0.bin|77791232|61062e64b475309e648516c853c7bd949344f1ce5c0921e9b121f905953ce9e3|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_1.bin|32740608|a7d9e88e510636b34c850bf19c660c38cdacbe64bd128c6bb4dcc710455db81d|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_2.bin|31866624|eb5af136518c33abd7c2eb66e154b5504ce27f62728aafffd8fca26a3cab64a9|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_3.bin|33505024|482d32bfefe36ec9ee452d88c25cce42f31d8350e4abccc8f4727e4006ab2859|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_4.bin|32000000|b3d1ecb2553ae323c95b19e231dc74e1ef34d63094ccf0dd3e79a37f312663f3|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_5.bin|31866624|2c753a811fbea6e0292caf39d9f9ceeb8cb5ff74a183f7350be3f846f3013438|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_6.bin|33505024|52d543cee1e1d6526dae4a5a36a69c1bafa222d1e3e95c4ee46456d56f1aeab2|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_7.bin|32000000|3d9047c2603d24b4ca8e689bc924a7715224205ba591504238ff5910e8542c65|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|params_shard_8.bin|30097152|13985d7899bf0188ff5a0d37fe6254a8b3e3bf7e4aba0d198de1469faa9ef9b4|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|tokenizer.json|11422654|aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|vocab.json|2776833|ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|merges.txt|1671853|8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3-0.6B-q4f16_1-MLC|8c14ce481d4c692769976ad52afea453a102df19|tokenizer_config.json|9676|bbc2c089e3bef8753f63348c10595767be8998bc6ca7c7ebcaada346d401fba8|apache-2.0|Qwen3-0.6B-q4f16_1-MLC|browser-desktop,browser-phone
'
# Llama 3.2 1B — the trial row on a phone. Its `tokenizer_files` are two, not four: no vocab.json and
# no merges.txt in this repo at all.
WEIGHTS="$WEIGHTS"'
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|mlc-chat-config.json|2329|0ec513b54b419ad471006430686bdcffaae7102b41f7b0246fbfcde2517acc7f|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|tensor-cache.json|67081|cf7c1825a9e0d7111bca7f65d8d9de7789f9121579e9500150469543a2975c17|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|ndarray-cache.json|67081|cf7c1825a9e0d7111bca7f65d8d9de7789f9121579e9500150469543a2975c17|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_0.bin|131334144|17f0334f88adb9a6a23cc702b1fd895e6a159d164eae2520358c8c1d3fccc9ed|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_1.bin|16777216|76b9e11e8fdb82d6d3edbba334bbf59f6fd080e8138baf6bca956af9c886c956|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_2.bin|31498240|203ba6b3283b604a8200a1f06051f85c5a9003a606ba89c2f5d47ce9d08ee2fa|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_3.bin|30679040|e1bc66ba5102f6971c0ff430234405a3a5831f13ff88301f02094fe50cb0764a|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_4.bin|32116736|19d1b44307b23060f5f3acee5a0b5abf22fcfea4a3d2e8f4469d00aeec5a4ce3|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_5.bin|16777216|aa2a7f2ec3a7f3ac0c42e698bec4a3ce30e8ebfabe1f9d7f4bede1ddbb92e1e8|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_6.bin|25444352|2a2d03e4a918dbd3ac1899fb155147013959edbd5cf233947d6900936fc7a419|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_7.bin|31854592|0918287f31f10dd760ed405ca10571dce9fcb621f42978cd3b5c0d2dce6b4304|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_8.bin|30679040|a34bdd87a4d0ccb5baec1e5bfbd66bb407d04bb3d8d966d53c8bff9ebcae5093|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_9.bin|32116736|a9b2a284c794fc23919a74210ec5cda44f9068126e37ad33c7547c812954cd01|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_10.bin|16777216|bf02d53bd89d7c7f46b2f64d9d851cdf1b4a4dd1b873369e633e97056307f8d5|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_11.bin|25444352|578a5f48dac3bc367c8ad2b3da30148686366f1b5d626de2e4083a115a985e67|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_12.bin|31854592|1237ea88c9640ad3498cb59222c2a3a1d5ec47fa91a52c409f1ad9b53a4ada59|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_13.bin|30679040|42e95969cf75ffce16661b77704cdb556dcc499070b026ce8f350235348e5584|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_14.bin|32116736|d7c96577cee90e7254a18af800480c249e0860b3b887e0497647032ea4eb1c59|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_15.bin|16777216|88cf9a9d4a903b765e17528be0462be1abd6b328de02b830b8d37e32deb55fbc|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_16.bin|25444352|aac1472bd13261a475c06e3aaa5fc87dd78b5a2c97a2cdac7ace244158e5035e|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_17.bin|31854592|e8b201b70ba99337c84fe9611e18f1e48564a273168cf5cdb6fcb173dfec749c|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_18.bin|30679040|ed30fdf696b521b2ed18d91933d965f9aaecf23601d1f5b0a215598cc2bfae69|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_19.bin|32116736|d93f253fdf638757eb0003d7d9b0f75ae7c9c4e36323c5df5f486dcde9790249|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_20.bin|16777216|2bcd8a5d7a3841cc9ded6b3d46fe63adb845dbabf83ee08164b8676161e8cd6a|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|params_shard_21.bin|25444352|2b0072e9cbdc7698cf2eefe9355e2281b1a817f58894f1b3b2f15e103de799c3|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|tokenizer.json|9085657|79e3e522635f3171300913bb421464a87de6222182a0570b9b2ccba2a964b2b4|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC|2a37b0a5ecb622d51ddc2fac74de0b95872affd7|tokenizer_config.json|54528|9823dcfdc1121869029da45192238e85cf44f0b232a6d9dc20e4fe6f4242a14e|llama3.2|Llama-3.2-1B-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
'
# SmolLM2 360M — the tiny fallback, and the smallest thing here that still follows an instruction.
WEIGHTS="$WEIGHTS"'
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|mlc-chat-config.json|2021|b7329699d6fdbf5a4f68a0c42b14250f4beab2cabbfa120fae6c924e7dcd8f2c|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|tensor-cache.json|124230|55a84311c4516c04218947b0633a5bb9365f9873ecdb69757f5e308ef87c515b|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|ndarray-cache.json|124230|55a84311c4516c04218947b0633a5bb9365f9873ecdb69757f5e308ef87c515b|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_0.bin|33459840|5d5807a95573ed1d72e8c7f2bac2911ba1ad78bb486ab9745693eb51e8b7616c|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_1.bin|33200640|7f6901def1d79db3c3eabca3e271ce7af131d3bec599971b98ad66f3cdbc3729|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_2.bin|33200640|bb2d45b7b35602e0667575de94f750dd1ec5cd5d01a840c2f2fb9bdc553fc66a|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_3.bin|33200640|0f5c419205d2d03508dbd10f937c1508902ae4ea5330a6493b3e2e7ef0df7ed0|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_4.bin|33200640|959bd10c37b9634a077e636be15e59059bea6a9a152de2e7bab81d248d0644e6|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_5.bin|33200640|99c3b1c9ef35f322013e07c607ae9c271e5895138e347a7e60acbbe1645407e8|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|params_shard_6.bin|4151040|09b74f2ad1f35fcacc6567b6b6b0fc4a69dd6191dd94fad413a252096693c8c2|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|tokenizer.json|2104556|9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|vocab.json|800662|82b84012e3add4d01d12ba14442026e49b8cbbaead1f79ecf3d919784f82dc79|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|merges.txt|466391|0b54e8aa4e53d5383e2e4bc635a56b43f9647f7b13832d5d9ecd8f82dac4f510|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC|3a622fd89e0216e8bb10c410c007c786baa8a033|tokenizer_config.json|3764|a27f638bd2831f5c3dea654a75838930f2b11fbe550c4d4e1d5d7bd07157b2ee|apache-2.0|SmolLM2-360M-Instruct-q4f16_1-MLC|browser-desktop,browser-phone
'
# Qwen3.5 0.8B — THE PHONE'S DEFAULT since 2026-09-13, and the reason this round exists. 447 MB of
# weights under a library compiled here (see LOCAL_LIBS) rather than found: nobody publishes a
# low-memory `qwen3_5` library, and the stock one reserves 391 MB of batch state on its own.
#
# TWO THINGS ABOUT THIS REPO ARE UNLIKE THE THREE ABOVE:
#
# · IT HAS NO `ndarray-cache.json` AT ALL — only `tensor-cache.json`, which is the name web-llm 0.2.85
#   actually reads (grep the installed `lib/`: six hits, all `tensor-cache.json`). The older repos
#   carry both and this one does not, so only the name that is fetched is mirrored. The twin guard in
#   `packages/agent-models/test/webllm.test.ts` requires `tensor-cache.json` of every directory and
#   `ndarray-cache.json` only where the source repo publishes one.
# · `tensor-cache-b16.json` and `.gitattributes` are deliberately left behind: the first is an
#   alternate manifest nothing here asks for, the second is not part of a model.
#
# `vocab.json` and `merges.txt` are in `tokenizer_files`, so both are fetched and both are here.
WEIGHTS="$WEIGHTS"'
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|mlc-chat-config.json|2358|1ea93c2b8b396a3754516d0c4b6f4b6881c2930ca2cc6cb2cf00e511e6be86a9|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|tensor-cache.json|167512|bab74fa529512ca7641f6a4aea0baeab26742d28886e79aac11b09fa8738c0df|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_0.bin|127139840|414681bc0134320f15d4591521588dd88ae97e6e6a92242a1c2900d6548e99f5|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_1.bin|33193984|f23ba01d17f1eaee9f557f48b65bbba80a272e522e96076052037139e58bcce1|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_2.bin|32243712|98cf1af3ce6740e1ef8dd9a0148c767c3b0e831e59d140bfada52afa57bb4184|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_3.bin|31850496|c76000a164a9893f81ff678bf80a90bcba6d00a450f81a7a52f1c1804b99bde4|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_4.bin|33030144|0079356e628317d9bf5d63a297b06c4240470edbb6caa3dbf49daceedeeecf72|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_5.bin|33030144|55391999df3b47f96cffe523783092ca3981a088fe1f4602b4270156f8975d3f|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_6.bin|30965760|44ec47561a8b0e71569fcb6c3995bea48257b6e1f64f838d0e42b7d06953b44b|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_7.bin|33030144|3e299baff5304ad5a7c767a4f8048e850d3cd4d8afc99e86e4daf64708c81ba5|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_8.bin|32735232|944ef481f34d54251c7b8408a1ea319a74982abef4535361ecaf7c20bbda228f|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_9.bin|33030144|4913895152c4d17032eca8f7dbbd7adc8324802ec99db4d41eb7c98a5cadf706|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|params_shard_10.bin|3688064|97d2931620ee85c76d2520cec5dab1a56c4061680aae1d46dd52608296211314|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|tokenizer.json|12807982|5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|vocab.json|6722759|ce99b4cb2983d118806ce0a8b777a35b093e2000a503ebde25853284c9dfa003|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|merges.txt|3353259|a9d356d7bdf1ef4949e3e748e95b8e10ad9d4e2e838eddc38a0a7b6b94d1db8d|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC|0ec138972555613c1d7812a821778ad0398c8790|tokenizer_config.json|16709|49e2b6e395f959f077f1e992b338919c0d4a9732fc6e613995e06557f843500c|apache-2.0|Qwen3.5-0.8B-q4f16_1-MLC|browser-desktop,browser-phone
'

# ── The compiled WebGPU libraries ───────────────────────────────────────────────────────────────
#
# source | file | bytes | sha256 | licence | attribution
#
# `source` is a full URL rather than a repo, because these come from two different places: the two
# low-memory libraries from a Hugging Face repo, the two `_cs1k` ones from mlc-ai's own
# `binary-mlc-llm-libs`, which is a git repo and not a model. Both are fetched by the Worker exactly
# as a weight is, and hashed on the way through.
#
# The low-memory pair was built 2026-09-10 with apache/tvm e85fbb1, mlc-llm 9fa644f5, emsdk 4.0.23,
# for WebLLM 0.2.85 (`@mlc-ai/web-runtime` 0.27) — the same runtime this repo installs, which is what
# makes them loadable at all: a library and a runtime that disagree fail at instantiation.
#
# The `_cs1k` pair is mirrored unchanged and is NOT an improvement on anything — it is the same
# library web-llm would have fetched from raw.githubusercontent, moved so that a phone offered the
# Llama trial or the SmolLM2 fallback talks to one host and one Content-Security-Policy entry.
HF_LIBS='https://huggingface.co/RiverRider/blackwindow-mlc-libs/resolve/4fce323c37ea912ee8ba28823ec34e37028dec9f'
GH_LIBS='https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_84/base'
LIBS="
$HF_LIBS/Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm|Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm|6210794|69ad0e534c2ba1407ba2255c2b3241b1c32ce894a8ee60b4ad95ca9f381a4cd5|apache-2.0|Sunstone North Labs LLC (RiverRider/blackwindow-mlc-libs)
$GH_LIBS/Llama-3.2-1B-Instruct-q4f16_1_cs1k-webgpu.wasm|Llama-3.2-1B-Instruct-q4f16_1_cs1k-webgpu.wasm|5320982|2aa9b5f0c8de532f6cbf6bb7b863aaa02645bf6fff856083b202f968712d3f92|apache-2.0|MLC AI (mlc-ai/binary-mlc-llm-libs)
$GH_LIBS/SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm|SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm|5708562|5c20098605780550c40e9c64d288dd6e369707a08d4133037156019b064ad41b|apache-2.0|MLC AI (mlc-ai/binary-mlc-llm-libs)
"

# ── The libraries COMPILED HERE (2026-09-13) ─────────────────────────────────────────────────────
#
# file | bytes | sha256 | licence | attribution
#
# WHY A SECOND TABLE INSTEAD OF A THIRD URL. These three have no source URL: they were built on this
# Mac and exist nowhere else, so the edge-copy Worker — which fetches a URL — cannot carry them. They
# are 5–7 MB each, far under `wrangler r2 object put`'s 300 MiB ceiling, so they go up directly, with
# the sha256 checked LOCALLY before the upload and the byte count checked at `$DL_URL` after it. The
# discipline is the same; only the direction of the bytes differs.
#
# THE SOURCE DIRECTORY IS NOT IN THIS REPO. 17 MB of build output does not belong in git, and a
# re-run does not need it: `copy_one`'s `Content-Length` check short-circuits a file already on the
# mirror, so the only run that needs `WEBLLM_LIB_SRC` is the one that first publishes a new library.
# The build itself is reproducible from the recipe in the handoff note ("Phone tier"), and the
# MANIFEST.md written beside the output carries the toolchain pins and the three traps.
#
#   mlc_llm compile <model>/mlc-chat-config.json --device webgpu --quantization q4f16_1 \
#     --overrides "context_window_size=1024;prefill_chunk_size=128;max_batch_size=1" \
#     -o dist/<model>-q4f16_1-webgpu-phone.wasm
#
# `max_batch_size=1` IS NOT COSMETIC. Qwen3.5's hybrid linear attention sizes its RNN state per batch
# slot, so the stock 128 slots alone cost 391 MB of temporary buffer; at 1 the whole temporary
# reservation is 130 MB. The Llama and SmolLM2 rebuilds are here for a plainer reason — the prebuilt
# `_cs1k` libraries above reserve their working buffers at `prefill_chunk_size=1024`.
#
# Built with mlc-llm 0.20.0.dev0 / TVM 0.20.0 (mlc.ai/wheels, release `mlc-ai/package@v0.9.dev0`),
# apache-tvm-ffi pinned at exactly 0.1.11, Emscripten 4.0.23-git. Apache-2.0, as build output of
# MLC LLM and Apache TVM, both Apache-2.0.
WEBLLM_LIB_SRC="${WEBLLM_LIB_SRC:-}"
LOCAL_LIBS="
Qwen3.5-0.8B-q4f16_1-webgpu-phone.wasm|6352616|2cb9755ec4fd10db410d0a77d97abb1e30550220a77f4fae9b506a630255cd66|apache-2.0|Built from mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC with MLC LLM 0.20.0 (00, 2026-09-13)
Llama-3.2-1B-Instruct-q4f16_1-webgpu-phone.wasm|5475172|69071d23d13174ed7e012af50466dcfa8df79f6eac9a66db64936478022f721b|apache-2.0|Built from mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC with MLC LLM 0.20.0 (00, 2026-09-13)
SmolLM2-360M-Instruct-q4f16_1-webgpu-phone.wasm|5862493|d7c92678313b31dd86f4a8d2ffb03ccf868857ca793d499c133bc369f48becc9|apache-2.0|Built from mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC with MLC LLM 0.20.0 (00, 2026-09-13)
"
# ── THE SAME THREE, RECOMPILED AT A WIDER WINDOW (2026-09-13, second round) ──────────────────────
#
# THE 1,024-TOKEN WINDOW ABOVE COULD NOT HOLD ONE PWA TURN. It loaded, it answered a question typed
# straight at it, and it refused every turn of the agent loop — the system prompt trimmed to 45 % of
# 1,024 is 460 tokens, and the tool list plus the message plus somewhere to put an answer is not what
# is left. So these three are the same models, the same toolchain and the same
# `prefill_chunk_size=128;max_batch_size=1`, with ONLY `context_window_size` changed:
#
#   mlc_llm compile … --overrides "context_window_size=<CTX>;prefill_chunk_size=128;max_batch_size=1" \
#     -o dist/<model>-q4f16_1-webgpu-phone-ctx<CTX>.wasm
#
# `ctx` IS IN THE FILE NAME because the window is the only thing that distinguishes these bytes from
# the ones above, and both sets stay on the mirror: an immutable URL is a promise, and a browser that
# already holds the 1,024 build in Cache Storage must keep being able to load it.
#
# LLAMA IS AT 2,048 AND THE OTHER TWO AT 4,096, and that is arithmetic rather than caution. Its KV
# cache is 0.031 MB/token against 663 MB of parameters, so a 4,096 window puts it at 802 MB, past the
# 780 MB an iPhone tab is budgeted. 2,048 lands at 738 MB. Qwen3.5 at 4,096 is 726 MB and SmolLM2 is
# 357 MB, both with room. The per-model totals are in `MANIFEST-ctx4096.md` beside the build output —
# and note that mlc_llm's own "Total memory usage with a 4K KV cache" line is always for 4,096 tokens
# whatever the library was compiled with, so for Llama it reads 802 and the real figure is 738.
#
# Proven before publishing, the same way the first round was: each library loaded in headless
# Chromium on WebGPU and answered a ~1,400-token prompt — past the old window by a third — with the
# marker fact planted at the top of it recalled by the two larger models.
LOCAL_LIBS="$LOCAL_LIBS"'
Qwen3.5-0.8B-q4f16_1-webgpu-phone-ctx4096.wasm|6352616|682d0da8454edc74b21caadeab4942d340aa5b50f7b27555cdbd20d7734c000f|apache-2.0|Built from mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC with MLC LLM 0.20.0 at ctx 4096 (00, 2026-09-13)
Llama-3.2-1B-Instruct-q4f16_1-webgpu-phone-ctx2048.wasm|5475172|c604fbdc65eaa373721f712e948975b9591191004aab6cf0b0b860fb0738f500|apache-2.0|Built from mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC with MLC LLM 0.20.0 at ctx 2048 (00, 2026-09-13)
SmolLM2-360M-Instruct-q4f16_1-webgpu-phone-ctx4096.wasm|5862493|0f43560d8f1c28fbd42671d3d55032624b022dd2a5fbfa47571d6a183633d5a7|apache-2.0|Built from mlc-ai/SmolLM2-360M-Instruct-q4f16_1-MLC with MLC LLM 0.20.0 at ctx 4096 (00, 2026-09-13)
'

WRANGLER="${WRANGLER:-wrangler}"
command -v "$WRANGLER" >/dev/null || { echo "wrangler not found (brew install wrangler)" >&2; exit 1; }

# The tool Worker lives for this run only, exactly as in the LiteRT script: its token is minted here
# and travels as a --var, so a deploy nobody is running cannot be called, and `trap` takes it down on
# any exit.
MIRROR_DIR="$(cd "$(dirname "$0")/r2-mirror" && pwd)"
MIRROR_TOKEN=""; MIRROR_URL=""
deploy_mirror() {
  [ $DRY -eq 1 ] && return 0
  MIRROR_TOKEN=$(head -c 32 /dev/urandom | base64 | tr -d '/+=' | head -c 40)
  local out
  out=$("$WRANGLER" deploy --config "$MIRROR_DIR/wrangler.jsonc" --var "MIRROR_TOKEN:$MIRROR_TOKEN" 2>&1) || { echo "$out" >&2; exit 1; }
  MIRROR_URL=$(echo "$out" | grep -oE 'https://r2-mirror[^ ]*\.workers\.dev' | head -1)
  [ -n "$MIRROR_URL" ] || { echo "could not read the workers.dev URL from wrangler's output:" >&2; echo "$out" >&2; exit 1; }
  local i=0
  until [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$MIRROR_URL")" = "403" ]; do
    i=$((i + 1)); [ $i -le 30 ] || { echo "mirror worker never came up at $MIRROR_URL" >&2; exit 1; }
    sleep 2
  done
  sleep 8
  echo "· mirror worker up at $MIRROR_URL"
}
remove_mirror() {
  [ -n "$MIRROR_URL" ] || return 0
  "$WRANGLER" delete --config "$MIRROR_DIR/wrangler.jsonc" --force >/dev/null 2>&1 && echo "· mirror worker removed" || echo "! could not remove the r2-mirror worker — run: wrangler delete --config scripts/r2-mirror/wrangler.jsonc" >&2
  MIRROR_URL=""
}
trap remove_mirror EXIT
deploy_mirror

# One file, from `url` to `key`, verified both ends. Used by both tables.
copy_one() {
  local url="$1" key="$2" bytes="$3" sha="$4" ctype="$5"
  local have result status log attempt
  have=$(curl -sI "$DL_URL/$key" | awk 'tolower($1)=="content-length:"{gsub("\r","",$2);print $2}' | tail -1)
  if [ "${have:-}" = "$bytes" ]; then echo "= $key already mirrored ($bytes bytes)"; return 0; fi
  echo "→ $key ($((bytes / 1048576)) MB)"
  [ $DRY -eq 1 ] && return 0
  local payload
  payload=$(python3 -c 'import json,sys; print(json.dumps({"url":sys.argv[1],"key":sys.argv[2],"sha256":sys.argv[3],"bytes":int(sys.argv[4]),"contentType":sys.argv[5]}))' "$url" "$key" "$sha" "$bytes" "$ctype")
  result=""
  for attempt in 1 2 3; do
    log=$(mktemp -t webllm-mirror.XXXXXX)
    status=$(curl -sS -N -o >(tee "$log" | awk '/^part /{printf "\r   %s", $0; fflush(); next} {printf "\n%s\n", $0; fflush()}' >&2) \
      -w '%{http_code}' -X POST "$MIRROR_URL" -H "x-mirror-token: $MIRROR_TOKEN" \
      -H "content-type: application/json" --data "$payload" || echo 000)
    wait
    printf '\n' >&2
    result=$(grep -E '^(ok|error) ' "$log" | tail -1 || true)
    rm -f "$log"
    [ "$status" = "200" ] && [ -n "$result" ] && break
    echo "! attempt $attempt: status $status, ${result:-no verdict} — retrying in 10 s" >&2; sleep 10
  done
  case "$result" in
    "ok $key $bytes $sha") ;;
    *) echo "✘ mirror of $key failed: $result" >&2; exit 1 ;;
  esac
  have=$(curl -sI "$DL_URL/$key" | awk 'tolower($1)=="content-length:"{gsub("\r","",$2);print $2}' | tail -1)
  [ "${have:-}" = "$bytes" ] || { echo "✘ $DL_URL/$key answers $have bytes, expected $bytes" >&2; exit 1; }
  echo "✓ $key sha256 ok, $bytes bytes at $DL_URL/$key"
}

# One LOCAL file, from this disk to `key`, verified before it leaves and after it lands.
#
# The verdict `copy_one` gets from the Worker is replaced here by a `shasum` on the way out: nothing
# is uploaded whose bytes do not already match the table, so a stale table fails before it costs an
# upload rather than after. The `Content-Length` check at the end is the same one, unchanged — it is
# what proves the public URL serves what was sent.
put_local() {
  local file="$1" key="$2" bytes="$3" sha="$4" ctype="$5"
  local have got size
  have=$(curl -sI "$DL_URL/$key" | awk 'tolower($1)=="content-length:"{gsub("\r","",$2);print $2}' | tail -1)
  if [ "${have:-}" = "$bytes" ]; then echo "= $key already mirrored ($bytes bytes)"; return 0; fi
  [ -n "$WEBLLM_LIB_SRC" ] || { echo "✘ $key is not on the mirror and WEBLLM_LIB_SRC is unset — point it at the directory holding $file" >&2; exit 1; }
  local src="$WEBLLM_LIB_SRC/$file"
  [ -f "$src" ] || { echo "✘ $src does not exist" >&2; exit 1; }
  size=$(wc -c < "$src" | tr -d ' ')
  [ "$size" = "$bytes" ] || { echo "✘ $src is $size bytes, the table says $bytes" >&2; exit 1; }
  got=$(shasum -a 256 "$src" | awk '{print $1}')
  [ "$got" = "$sha" ] || { echo "✘ $src sha256 $got != $sha" >&2; exit 1; }
  echo "→ $key ($((bytes / 1048576)) MB, from this disk)"
  [ $DRY -eq 1 ] && return 0
  "$WRANGLER" r2 object put "$R2_BUCKET/$key" --file "$src" --remote --content-type "$ctype" \
    --cache-control "public, max-age=31536000, immutable" >/dev/null
  have=$(curl -sI "$DL_URL/$key" | awk 'tolower($1)=="content-length:"{gsub("\r","",$2);print $2}' | tail -1)
  [ "${have:-}" = "$bytes" ] || { echo "✘ $DL_URL/$key answers $have bytes, expected $bytes" >&2; exit 1; }
  echo "✓ $key sha256 ok, $bytes bytes at $DL_URL/$key"
}

mirrored=()
while IFS='|' read -r repo commit file bytes sha licence model hosts; do
  [ -z "$repo" ] && continue
  hosts="${hosts:-browser-desktop}"
  # THE `resolve/main/` SEGMENT IS THE LIBRARY'S, not a choice: see the header. It is written here,
  # once, so no catalogue row ever has to know about it.
  key="webllm/$model/resolve/main/$file"
  if [ -n "$ONLY" ] && [[ "$key" != *"$ONLY"* ]]; then continue; fi
  case "$file" in
    *.json) ctype="application/json; charset=utf-8" ;;
    *.txt) ctype="text/plain; charset=utf-8" ;;
    *) ctype="application/octet-stream" ;;
  esac
  copy_one "https://huggingface.co/$repo/resolve/$commit/$file" "$key" "$bytes" "$sha" "$ctype"
  mirrored+=("weights|$repo|$commit|$file|$bytes|$sha|$licence|$model|$hosts")
done <<< "$WEIGHTS"

while IFS='|' read -r url file bytes sha licence attribution; do
  [ -z "$url" ] && continue
  key="webllm/libs/$file"
  if [ -n "$ONLY" ] && [[ "$key" != *"$ONLY"* ]]; then continue; fi
  copy_one "$url" "$key" "$bytes" "$sha" "application/wasm"
  mirrored+=("lib|$url|$file|$bytes|$sha|$licence|$attribution")
done <<< "$LIBS"

# The same `lib|` shape, so the catalogue and LICENSES.md treat them identically. `source` is the
# public URL rather than a path on this Mac: what a reader of the catalogue can actually fetch is the
# mirror's copy, and where it was built is what `attribution` says.
while IFS='|' read -r file bytes sha licence attribution; do
  [ -z "$file" ] && continue
  key="webllm/libs/$file"
  if [ -n "$ONLY" ] && [[ "$key" != *"$ONLY"* ]]; then continue; fi
  put_local "$file" "$key" "$bytes" "$sha" "application/wasm"
  mirrored+=("lib|$DL_URL/$key|$file|$bytes|$sha|$licence|$attribution")
done <<< "$LOCAL_LIBS"

# ── The catalogue beside the files ───────────────────────────────────────────────────────────────
#
# NOT THE SAME DOCUMENT AS `litert/catalog.json`, and deliberately so. That one is joined to the
# package's rows by the app's picker and decides what is OFFERED; this one is a MANIFEST — what is in
# the bucket, from where, under which licence, at which size and hash. The WebLLM rows are offered
# from `WEBLLM_CATALOG` in `@00/agent-models`, which is compiled into the bundle and needs no network,
# and the twin guard in `test/webllm.test.ts` reads THIS SCRIPT to check that no row points at bytes
# that are not published here.
#
# One asset per model directory, with its files added up, plus one per library. No aggregate sha256
# on a model: sixteen files have sixteen hashes and no single one, and a made-up one would be worse
# than none — each was verified on the way into the bucket, and the per-file hashes are in the table
# above.
write_catalog() {
  local dest="$1" first=1 entry
  local kind repo commit file bytes sha licence model hosts url attribution
  local models total count
  {
    echo '{ "version": 1, "base": "'"$DL_URL"'/webllm", "publishedAt": "'"$(date -u +%Y-%m-%dT%H:%M:%SZ)"'",'
    echo '  "runtime": "webllm", "webllmVersion": "0.2.85",'
    echo '  "licensesUrl": "'"$DL_URL"'/webllm/LICENSES.md", "models": ['
    # `if` and not `[ … ] && echo`: the last entry in `mirrored` is a LIBRARY, so the `&&` would leave
    # the subshell at status 1 and `set -e` would take the whole publish down one line later. Found
    # by the first dry run.
    #
    # `awk '!seen[$0]++'` rather than `sort -u`: the de-duplication keeps THE TABLE'S OWN ORDER,
    # which is the order the catalogue lists and a reader compares against the table above.
    models=$(for entry in "${mirrored[@]}"; do
      IFS='|' read -r kind repo commit file bytes sha licence model hosts <<< "$entry"
      if [ "$kind" = "weights" ]; then echo "$model|$repo|$commit|$licence|$hosts"; fi
    done | awk '!seen[$0]++')
    while IFS='|' read -r model repo commit licence hosts; do
      [ -z "$model" ] && continue
      # The inner read uses THROWAWAY names (`_r`, `_b`, …) rather than the group's: reading a row
      # into `$model` here would overwrite the group being totalled, which is exactly how a per-model
      # byte count goes silently wrong halfway down a table.
      total=0; count=0
      for entry in "${mirrored[@]}"; do
        IFS='|' read -r kind _r _c _f _b _s _l _m _h <<< "$entry"
        [ "$kind" = "weights" ] || continue
        [ "$_m" = "$model" ] || continue
        total=$((total + _b)); count=$((count + 1))
      done
      [ $first -eq 1 ] || echo ','
      first=0
      printf '  { "id": "%s", "dir": "%s/resolve/main", "bytes": %s, "files": %s, "source": "https://huggingface.co/%s/tree/%s", %s, "hosts": %s }' \
        "$model" "$model" "$total" "$count" "$repo" "$commit" "$(licence_json "$licence")" "$(hosts_json "$hosts")"
    done <<< "$models"
    echo; echo '], "libs": ['
    first=1
    for entry in "${mirrored[@]}"; do
      IFS='|' read -r kind url file bytes sha licence attribution <<< "$entry"
      [ "$kind" = "lib" ] || continue
      [ $first -eq 1 ] || echo ','
      first=0
      printf '  { "file": "%s", "bytes": %s, "sha256": "%s", "source": "%s", %s, "attribution": "%s" }' \
        "$file" "$bytes" "$sha" "$url" "$(licence_json "$licence")" "$attribution"
    done
    echo; echo '] }'
  } > "$dest"
}

# The same three licences the sibling script writes, spelled the same way, so the two catalogues
# cannot disagree about what a Llama row asks of the person who runs it. The verbatim copies live on
# the `litert/` prefix because that is where the sibling publishes them and a second copy of a licence
# is a second copy that goes stale.
licence_json() {
  case "$1" in
    llama3.2) echo '"license": "llama3.2", "licenseName": "Llama 3.2 Community License", "licenseUrl": "https://www.llama.com/llama3_2/license/", "termsCopyUrl": "'"$DL_URL"'/litert/LLAMA_3_2_LICENSE.txt", "useRestrictionsUrl": "https://www.llama.com/llama3_2/use-policy", "attribution": "Built with Llama"' ;;
    mit) echo '"license": "mit", "licenseName": "MIT License", "licenseUrl": "https://opensource.org/license/mit"' ;;
    *) echo '"license": "'"$1"'", "licenseName": "Apache License 2.0", "licenseUrl": "https://www.apache.org/licenses/LICENSE-2.0"' ;;
  esac
}

hosts_json() {
  local out="" word
  for word in ${1//,/ }; do
    [ -n "$word" ] || continue
    out="$out${out:+,}\"$word\""
  done
  echo "[$out]"
}

# One entry per model and per library, with its attribution — the credits the mirror owes for
# redistributing somebody else's bytes. Written from the same tables, so it cannot drift from them.
write_licenses() {
  local dest="$1" entry kind url file bytes sha licence attribution model repo commit hosts seen=""
  {
    echo "# Licences and attribution — $DL_URL/webllm"
    echo
    echo "Published by \`scripts/publish-webllm-models.sh\` on $(date -u +%Y-%m-%d). Every file below is"
    echo "redistributed unchanged, byte for byte, and was sha256-verified on the way into the bucket."
    echo
    echo "## Model weights"
    echo
    for entry in "${mirrored[@]}"; do
      IFS='|' read -r kind repo commit file bytes sha licence model hosts <<< "$entry"
      [ "$kind" = "weights" ] || continue
      case "$seen" in *"|$model|"*) continue ;; esac
      seen="$seen|$model|"
      echo "### \`$model\`"
      echo
      echo "- Source: <https://huggingface.co/$repo/tree/$commit>"
      case "$licence" in
        llama3.2)
          echo "- Licence: Llama 3.2 Community License — <https://www.llama.com/llama3_2/license/>"
          echo "- Acceptable Use Policy: <https://www.llama.com/llama3_2/use-policy>"
          echo "- Verbatim copies: <$DL_URL/litert/LLAMA_3_2_LICENSE.txt>, <$DL_URL/litert/LLAMA_3_2_USE_POLICY.md>"
          echo "- **Built with Llama** (§1.b.i of the Community License asks that this line be displayed.)"
          ;;
        *)
          echo "- Licence: Apache License 2.0 — <https://www.apache.org/licenses/LICENSE-2.0>"
          ;;
      esac
      echo
    done
    echo "## Compiled WebGPU libraries"
    echo
    for entry in "${mirrored[@]}"; do
      IFS='|' read -r kind url file bytes sha licence attribution <<< "$entry"
      [ "$kind" = "lib" ] || continue
      echo "### \`libs/$file\`"
      echo
      echo "- Source: <$url>"
      echo "- By: $attribution"
      echo "- Licence: Apache License 2.0 — <https://www.apache.org/licenses/LICENSE-2.0>"
      echo "- sha256: \`$sha\` ($bytes bytes)"
      echo
    done
  } > "$dest"
}

if [ $DRY -eq 1 ]; then
  echo
  echo "── webllm/catalog.json this publish would write ─────────────────────────────"
  write_catalog /dev/stdout
  echo
  echo "── webllm/LICENSES.md this publish would write ──────────────────────────────"
  write_licenses /dev/stdout
  exit 0
fi

cat_json=$(mktemp -t webllm-catalog.XXXXXX.json)
write_catalog "$cat_json"
"$WRANGLER" r2 object put "$R2_BUCKET/webllm/catalog.json" --file "$cat_json" --remote --content-type application/json \
  --cache-control "public, max-age=300" >/dev/null
rm -f "$cat_json"

lic_md=$(mktemp -t webllm-licenses.XXXXXX.md)
write_licenses "$lic_md"
"$WRANGLER" r2 object put "$R2_BUCKET/webllm/LICENSES.md" --file "$lic_md" --remote \
  --content-type "text/markdown; charset=utf-8" --cache-control "public, max-age=3600" >/dev/null
rm -f "$lic_md"

echo "✓ $DL_URL/webllm/catalog.json and LICENSES.md list ${#mirrored[@]} files"
