# Project State
**Updated:** 2026-12-18
- **Current Milestone:** TaoEVM Guard v1.0.0 build & independent QA complete (ready for GitHub repo creation & Cloudflare Pages deployment)
- **Locked Decisions:**
  - Pinned `opentensor/subtensor` commit `2ef149c0960e9e5495af2833b35574cb4e69ee8a` (21 Subtensor `0x080x` + 2 crypto precompiles, 382 ABI functions).
  - Zero-`solc` TypeScript analyzer (`<20ms`) with 14 Bittensor-specific rules (`TAO001`..`TAO014`), SARIF 2.1.0, and CLI.
  - Read-only Cloudflare Pages web workbench + `/api/rpc` Function (20s edge cache + fallback, zero wallet/write txs).
- **Verified Done:**
  - 27/27 tests pass (`@taoevm-guard/core` 24/24 incl. live Mainnet RPC `getUidCount(1)`, `@taoevm-guard/cli` 3/3).
  - `scripts/verify.ps1` (`VERIFY OK`), `check-frontend.mjs` (0 FAIL / 0 WARN), desktop + mobile renders inspected.
  - 2-Stage Independent QA (`autopilot_workflow.py` Pass 1 `flash_lite` + Pass 2 `flash`): PASS (0 blockers, 0 majors; 7 minor edge cases fixed & re-verified).
- **Immediate Next Step:** User approval to initialize standalone GitHub repo `@Terrakin99/taoevm-guard` and deploy `apps/web` to Cloudflare Pages.
