import type { RuleDefinition } from "./types.js";

export const RULES: RuleDefinition[] = [
  {
    id: "TAO001",
    title: "Wei-to-Rao Precision Mismatch",
    severity: "error",
    category: "units",
    summary:
      "Subtensor EVM msg.value and balances use 18 decimals (wei), while Subtensor precompiles (IStakingV2, IAlpha, IGamma, ICrowdloan) expect 9-decimal rao (1 TAO = 1e9 rao).",
    fixGuidance:
      "Divide 18-decimal wei amounts by 1e9 (WEI_PER_RAO) before passing to rao-denominated precompiles, and validate msg.value % 1e9 == 0.",
  },
  {
    id: "TAO002",
    title: "Staking V1 (0x0801) and V2 (0x0805) Mixed",
    severity: "error",
    category: "staking",
    summary:
      "IStaking V1 (0x0801) takes payable msg.value in 18-dec wei, while IStakingV2 (0x0805) is non-payable and takes explicit uint256 amounts in 9-dec rao. Mixing both in one contract causes accounting and unit bugs.",
    fixGuidance:
      "Standardize on IStakingV2 (0x0000000000000000000000000000000000000805) with explicit rao amounts and remove 0x0801 references.",
  },
  {
    id: "TAO003",
    title: "Deprecated IStaking V1 (0x0801) Usage",
    severity: "warning",
    category: "staking",
    summary:
      "IStaking V1 (0x0801) is legacy (7 functions) and lacks dTAO slippage limits (addStakeLimit, removeStakeLimit) and subnet stake movement.",
    fixGuidance:
      "Migrate to IStakingV2 (0x0000000000000000000000000000000000000805) and convert wei amounts to rao.",
  },
  {
    id: "TAO004",
    title: "DELEGATECALL / CALLCODE to Foreign-Frame-Restricted Precompile",
    severity: "error",
    category: "security",
    summary:
      "Subtensor's Precompiles::accepts_foreign_frame() rejects DELEGATECALL and CALLCODE to state-changing precompiles with 'Cannot be called with DELEGATECALL or CALLCODE'.",
    fixGuidance:
      "Invoke state-changing Subtensor precompiles via regular CALL (typed interface call or .call), never .delegatecall or .callcode.",
  },
  {
    id: "TAO005",
    title: "H160 Address or SS58 String Passed as bytes32 Substrate Pubkey",
    severity: "error",
    category: "addressing",
    summary:
      "Subtensor precompiles require a 32-byte Substrate AccountId (bytes32), not a 20-byte EVM address (msg.sender / address) or raw SS58 string.",
    fixGuidance:
      "Pass a validated bytes32 Substrate public key, or map an EVM address via IAddressMapping(0x080c).addressToAccountId(addr).",
  },
  {
    id: "TAO006",
    title: "Unnormalized u16 (0..65535) Metagraph Score",
    severity: "warning",
    category: "metagraph",
    summary:
      "IMetagraph (0x0802) returns PerU16 fixed-point uint16 scores in [0, 65535], not 0..100 percentages. Comparing raw scores against small thresholds or multiplying without dividing by 65535 produces wrong results.",
    fixGuidance:
      "Normalize against type(uint16).max (65535), e.g., (uint256(score) * 10_000) / 65535 for basis points.",
  },
  {
    id: "TAO007",
    title: "Unknown 0x080x Subtensor Precompile Address",
    severity: "error",
    category: "precompile",
    summary:
      "Address falls in the Subtensor precompile range (0x0800..0x08ff) but is not registered in opentensor/subtensor Precompiles::used_addresses(). Low-level calls to unregistered addresses succeed with empty return data.",
    fixGuidance:
      "Verify the target address against the official 21 Subtensor precompiles (0x0800..0x0814).",
  },
  {
    id: "TAO008",
    title: "Mismatched Precompile Selector or Unknown Method",
    severity: "error",
    category: "precompile",
    summary:
      "The called method name or 4-byte selector does not exist on the target Subtensor precompile ABI and will revert at runtime.",
    fixGuidance:
      "Check the exact function signature and selector against the official precompile ABI in packages/core/src/generated/precompiles.json.",
  },
  {
    id: "TAO009",
    title: "Unchecked Low-Level Precompile Call Return Value",
    severity: "error",
    category: "security",
    summary:
      "Low-level .call() or .staticcall() to a Subtensor precompile does not verify the boolean success flag, silently ignoring Substrate extrinsic reverts.",
    fixGuidance:
      "Capture `(bool ok, bytes memory ret)` and assert `require(ok, 'precompile call failed');`.",
  },
  {
    id: "TAO010",
    title: "Value Sent to Non-Payable Precompile Function",
    severity: "error",
    category: "precompile",
    summary:
      "Attaching `{value: ...}` to a non-payable or view Subtensor precompile call (such as IStakingV2 0x0805 or IMetagraph 0x0802) reverts at the precompile dispatch layer.",
    fixGuidance:
      "Remove `{value: ...}` from non-payable precompile calls; IStakingV2 pulls from the caller's mapped Substrate balance.",
  },
  {
    id: "TAO011",
    title: "Deprecated IMetagraph.getRank() or getTrust() Always Returns 0",
    severity: "warning",
    category: "metagraph",
    summary:
      "In opentensor/subtensor precompiles/src/metagraph.rs, getRank() and getTrust() are deprecated and hardcoded to return 0.",
    fixGuidance:
      "Use getVtrust(), getConsensus(), getIncentive(), or getDividends() instead of getRank() / getTrust().",
  },
  {
    id: "TAO012",
    title: "Unbounded Slippage on Dynamic TAO (dTAO) Staking",
    severity: "warning",
    category: "staking",
    summary:
      "Calling IStakingV2.addStake / removeStake / swapStake without a limit price exposes dTAO subnet staking to AMM slippage and sandwich attacks.",
    fixGuidance:
      "Prefer addStakeLimit / removeStakeLimit / swapStakeLimit with an explicit limitPrice and allowPartial flag.",
  },
  {
    id: "TAO013",
    title: "Wei-to-Rao Dust Truncation Risk",
    severity: "warning",
    category: "units",
    summary:
      "Integer division `msg.value / 1e9` truncates sub-rao wei remainders (< 1e9 wei) unless checked or refunded, trapping dust in the contract.",
    fixGuidance:
      "Add `require(msg.value % 1e9 == 0, 'sub-rao dust');` or refund `msg.value % 1e9` to the caller.",
  },
  {
    id: "TAO014",
    title: "Zero-Padding EVM H160 Instead of HashedAddressMapping",
    severity: "warning",
    category: "addressing",
    summary:
      "Casting an EVM address with `bytes32(uint256(uint160(addr)))` or `bytes32(bytes20(addr))` does not match Subtensor's Frontier HashedAddressMapping (`blake2b_256('evm:' || h160)`).",
    fixGuidance:
      "Call `IAddressMapping(0x000000000000000000000000000000000000080c).addressToAccountId(addr)` on-chain.",
  },
];

export const RULE_MAP = new Map<string, RuleDefinition>(RULES.map((r) => [r.id, r]));
