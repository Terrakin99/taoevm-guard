# TaoEVM Guard

TaoEVM Guard is a zero-`solc` Solidity static analyzer and live read-only precompile workbench for Bittensor Subtensor EVM. It catches Subtensor-specific contract bugs (wei vs. rao scaling errors, Staking V1/V2 mixups, `DELEGATECALL` reverts on signed-dispatch precompiles, unnormalized `u16` metagraph scores, bad `0x080x` addresses, and mismatched selectors) in under 20 ms, and lets you inspect live Mainnet and Testnet precompiles with zero wallet setup.

Built for the **2026 Bittensor Global Hackathon** (Track 2: Dev Tools & Infrastructure).

- **Live Web App:** https://taoevm-guard.pages.dev
- **Demo Video (YouTube):** https://youtu.be/qSV3WG79nYg
- **HackQuest Submission:** https://www.hackquest.io/projects/TaoEVM-Guard

[![Watch the TaoEVM Guard Demo](https://img.youtube.com/vi/qSV3WG79nYg/hqdefault.jpg)](https://youtu.be/qSV3WG79nYg)

## Why this exists

Deploying standard Solidity onto Bittensor Subtensor EVM introduces failure modes that regular EVM linters do not know about:

- **18-decimal wei vs. 9-decimal rao:** `msg.value` is denominated in wei (`1e18`), while `IStakingV2` (`0x0805`), `IAlpha` (`0x0808`), and `IGamma` (`0x0814`) expect 9-decimal rao (`1e9`). Passing `msg.value` directly overstates amounts by `10^9x`.
- **Foreign-frame reverts:** Subtensor's `Precompiles::accepts_foreign_frame()` rejects `DELEGATECALL` and `CALLCODE` on signed-dispatch precompiles (`0x0800`, `0x0801`, `0x0803`, `0x0804`, `0x0805`, `0x0808`..`0x080b`, `0x080d`, `0x080e`, `0x0814`).
- **Frontier `HashedAddressMapping`:** Zero-padding an EVM `address` into `bytes32` does not match Subtensor's `blake2b_256("evm:" || h160)` account derivation.
- **Metagraph `PerU16` scaling and deprecated getters:** `IMetagraph` (`0x0802`) returns `uint16` scores on a `0..65535` scale, and `getRank()` / `getTrust()` are deprecated in `opentensor/subtensor` and always return `0`.

## Ground-truth precompile registry

`scripts/sync-precompiles.mjs` fetches `precompiles/src/lib.rs`, the module `.rs` files (`const INDEX: u64`), and `precompiles/src/solidity/*.abi` directly from a pinned `opentensor/subtensor` commit (`2ef149c0960e9e5495af2833b35574cb4e69ee8a`) and writes `packages/core/src/generated/precompiles.json` (21 Subtensor `0x0800`..`0x0814` precompiles + 2 Substrate crypto precompiles `0x0402`..`0x0403`, 382 ABI functions, exact Keccak-256 selectors, and `acceptsForeignFrame` flags).

```bash
npm run sync:precompiles
```

## Quick start

```bash
npm install
npm run build
npm test
```

### CLI usage

```bash
# Human-readable table (exits 1 if errors are found)
node packages/cli/dist/src/cli.js check examples/vulnerable

# JSON output
node packages/cli/dist/src/cli.js check examples/fixed --format json

# SARIF 2.1.0 for GitHub Code Scanning
node packages/cli/dist/src/cli.js check ./src --format sarif > taoevm-guard.sarif

# List all 14 rules or all synced precompiles
node packages/cli/dist/src/cli.js rules
node packages/cli/dist/src/cli.js precompiles
```

### Static analysis rules (14 total)

| Rule | Severity | What it catches |
| :--- | :--- | :--- |
| `TAO001` | error | 18-dec `msg.value` or wei amount passed to a 9-dec rao precompile without `/ 1e9` |
| `TAO002` | error | Mixing `IStaking` V1 (`0x0801`) and `IStakingV2` (`0x0805`) in the same contract |
| `TAO003` | warning | Legacy `IStaking` V1 (`0x0801`) usage lacking dTAO slippage limits |
| `TAO004` | error | `delegatecall` or `callcode` to a precompile where `acceptsForeignFrame` is false |
| `TAO005` | error | EVM H160 `address` or SS58 `string` passed where `bytes32` Substrate pubkey is required |
| `TAO006` | warning | Unnormalized `u16` (`0..65535`) metagraph score compared against small numbers (`<= 100`) |
| `TAO007` | error | Unregistered address in the `0x0800`..`0x08ff` Subtensor precompile range |
| `TAO008` | error | Method name or 4-byte selector not present on the target precompile ABI |
| `TAO009` | error | Unchecked boolean return value on low-level `.call()` or `.staticcall()` to a precompile |
| `TAO010` | error | Sending `{value: ...}` to a non-payable or view precompile function |
| `TAO011` | warning | Calling deprecated `IMetagraph.getRank()` or `getTrust()` (hardcoded to return `0`) |
| `TAO012` | warning | Calling `IStakingV2.addStake` / `removeStake` / `swapStake` on dTAO subnets without a limit price |
| `TAO013` | warning | `msg.value / 1e9` without checking or refunding `msg.value % 1e9` sub-rao dust |
| `TAO014` | warning | Zero-padding an H160 address (`bytes32(uint256(uint160(a)))`) instead of `IAddressMapping(0x080c)` |

## Web workbench (Cloudflare Pages + Functions)

Run locally:

```bash
npm run dev:web
```

The web app includes three tabs:

1. **Solidity Guard:** Live browser-side static analyzer (no 30 MB `solc` WASM download) with 4 real-world Subtensor EVM fixtures, a 1-click **Apply Fix** toggle, inline diff preview, and copyable GitHub Actions CI workflow.
2. **Precompile Explorer:** Zero-key read-only `eth_call` runner against Mainnet (`https://lite.chain.opentensor.ai`, Chain ID `964`) and Testnet (`https://test.chain.opentensor.ai`, Chain ID `945`), backed by `apps/web/functions/api/rpc.ts` with 20-second edge caching and automatic upstream fallback. Defaults to `IMetagraph(0x0802).getUidCount(1)`.
3. **Seam Utilities:** Deterministic SS58 / `bytes32` / H160 Frontier `HashedAddressMapping` converter and TAO / Wei / Rao / `u16` unit and dust calculator.

## Foundry / Hardhat CI integration

Use the copyable GitHub Actions workflow inside the **Solidity Guard** tab (or clone this repo in CI and run `node packages/cli/dist/src/cli.js check ./src --format sarif > taoevm-guard.sarif`) to check Solidity pull requests and upload SARIF 2.1.0 findings to GitHub Code Scanning. This repository's own `.github/workflows/taoevm-guard.yml` runs unit tests and SARIF checks automatically on every push.

## License

MIT
