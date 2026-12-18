import type { FixtureContract } from "./types.js";

export const FIXTURE_CONTRACTS: FixtureContract[] = [
  {
    id: "wei-rao-overflow",
    name: "Wei / Rao Precision Overflow",
    summary:
      "Passes 18-decimal msg.value directly into IStakingV2 (0x0805) which expects 9-decimal rao, overstating stake by 10^9x and omitting slippage limits.",
    expectedRuleIds: ["TAO001", "TAO012"],
    vulnerableSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IStakingV2 {
    function addStake(bytes32 hotkey, uint256 amount, uint256 netuid) external;
    function addStakeLimit(
        bytes32 hotkey,
        uint256 amount,
        uint256 limitPrice,
        bool allowPartial,
        uint256 netuid
    ) external;
}

contract SubnetStakingVault {
    IStakingV2 constant STAKING_V2 = IStakingV2(0x0000000000000000000000000000000000000805);

    function depositAndStake(bytes32 hotkey, uint256 netuid) external payable {
        require(msg.value > 0, "zero value");
        // BUG: msg.value is 18-dec wei, but IStakingV2 expects 9-dec rao
        STAKING_V2.addStake(hotkey, msg.value, netuid);
    }
}
`,
    fixedSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IStakingV2 {
    function addStakeLimit(
        bytes32 hotkey,
        uint256 amount,
        uint256 limitPrice,
        bool allowPartial,
        uint256 netuid
    ) external;
}

contract SubnetStakingVault {
    uint256 constant WEI_PER_RAO = 1e9;
    IStakingV2 constant STAKING_V2 = IStakingV2(0x0000000000000000000000000000000000000805);

    function depositAndStake(
        bytes32 hotkey,
        uint256 netuid,
        uint256 limitPrice
    ) external payable {
        require(msg.value >= WEI_PER_RAO, "below 1 rao");
        require(msg.value % WEI_PER_RAO == 0, "sub-rao dust");
        uint256 raoAmount = msg.value / WEI_PER_RAO;
        STAKING_V2.addStakeLimit(hotkey, raoAmount, limitPrice, false, netuid);
    }
}
`,
  },
  {
    id: "v1-v2-staking-mixup",
    name: "Staking V1 / V2 Mixup & Payable Revert",
    summary:
      "Mixes deprecated IStaking V1 (0x0801) with IStakingV2 (0x0805) and attaches {value: msg.value} to non-payable IStakingV2.moveStakeLimit.",
    expectedRuleIds: ["TAO002", "TAO010"],
    vulnerableSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IStakingV1 {
    function addStake(bytes32 hotkey, uint256 netuid) external payable;
}

interface IStakingV2 {
    function moveStakeLimit(
        bytes32 originHotkey,
        bytes32 destinationHotkey,
        uint16 originNetuid,
        uint16 destinationNetuid,
        uint64 alphaAmount,
        uint64 limitPrice,
        bool allowPartial
    ) external;
}

contract DualStakingRouter {
    IStakingV1 constant LEGACY = IStakingV1(0x0000000000000000000000000000000000000801);
    IStakingV2 constant V2 = IStakingV2(0x0000000000000000000000000000000000000805);

    function stakeLegacy(bytes32 hotkey, uint256 netuid) external payable {
        LEGACY.addStake{value: msg.value}(hotkey, netuid);
    }

    function rebalanceV2(
        bytes32 fromHk,
        bytes32 toHk,
        uint16 fromNet,
        uint16 toNet,
        uint64 alphaAmount,
        uint64 limitPrice
    ) external payable {
        // BUG: moveStakeLimit is non-payable; attaching {value: msg.value} reverts
        V2.moveStakeLimit{value: msg.value}(fromHk, toHk, fromNet, toNet, alphaAmount, limitPrice, false);
    }
}
`,
    fixedSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IStakingV2 {
    function addStakeLimit(
        bytes32 hotkey,
        uint256 amount,
        uint256 limitPrice,
        bool allowPartial,
        uint256 netuid
    ) external;
    function moveStakeLimit(
        bytes32 originHotkey,
        bytes32 destinationHotkey,
        uint16 originNetuid,
        uint16 destinationNetuid,
        uint64 alphaAmount,
        uint64 limitPrice,
        bool allowPartial
    ) external;
}

contract StakingRouterV2 {
    IStakingV2 constant V2 = IStakingV2(0x0000000000000000000000000000000000000805);

    function stakeV2(bytes32 hotkey, uint256 netuid, uint256 limitPrice) external payable {
        require(msg.value >= 1e9, "below 1 rao");
        require(msg.value % 1e9 == 0, "dust");
        uint256 rao = msg.value / 1e9;
        V2.addStakeLimit(hotkey, rao, limitPrice, false, netuid);
    }

    function rebalanceV2(
        bytes32 fromHk,
        bytes32 toHk,
        uint16 fromNet,
        uint16 toNet,
        uint64 alphaAmount,
        uint64 limitPrice
    ) external {
        V2.moveStakeLimit(fromHk, toHk, fromNet, toNet, alphaAmount, limitPrice, false);
    }
}
`,
  },
  {
    id: "delegatecall-proxy-revert",
    name: "DELEGATECALL Proxy Foreign-Frame Revert",
    summary:
      "Calls state-changing IStakingV2 (0x0805) via delegatecall (rejected by Subtensor accepts_foreign_frame()) and ignores the return flag.",
    expectedRuleIds: ["TAO004", "TAO009"],
    vulnerableSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract StakingForwarder {
    address constant STAKING_V2 = 0x0000000000000000000000000000000000000805;

    function forwardUnstake(bytes32 hotkey, uint256 raoAmount, uint256 netuid) external {
        // BUG: Subtensor rejects DELEGATECALL on signed-dispatch precompiles
        STAKING_V2.delegatecall(
            abi.encodeWithSignature(
                "removeStakeLimit(bytes32,uint256,uint256,bool,uint256)",
                hotkey,
                raoAmount,
                0,
                true,
                netuid
            )
        );
    }
}
`,
    fixedSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract StakingForwarder {
    address constant STAKING_V2 = 0x0000000000000000000000000000000000000805;

    function forwardUnstake(
        bytes32 hotkey,
        uint256 raoAmount,
        uint256 limitPrice,
        uint256 netuid
    ) external {
        (bool ok, ) = STAKING_V2.call(
            abi.encodeWithSignature(
                "removeStakeLimit(bytes32,uint256,uint256,bool,uint256)",
                hotkey,
                raoAmount,
                limitPrice,
                false,
                netuid
            )
        );
        require(ok, "removeStakeLimit failed");
    }
}
`,
  },
  {
    id: "unscaled-u16-metagraph",
    name: "Unscaled u16 Metagraph Trust & Deprecated Getter",
    summary:
      "Compares raw uint16 validator trust (0..65535) directly against 80 as if it were a percentage, and calls deprecated getTrust() which always returns 0.",
    expectedRuleIds: ["TAO006", "TAO011"],
    vulnerableSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IMetagraph {
    function getVtrust(uint16 netuid, uint16 uid) external view returns (uint16);
    function getTrust(uint16 netuid, uint16 uid) external view returns (uint16);
}

contract ValidatorGate {
    IMetagraph constant METAGRAPH = IMetagraph(0x0000000000000000000000000000000000000802);

    function isTrustedValidator(uint16 netuid, uint16 uid) external view returns (bool) {
        uint16 vTrust = METAGRAPH.getVtrust(netuid, uid);
        uint16 legacyTrust = METAGRAPH.getTrust(netuid, uid);
        // BUG: vTrust is 0..65535 (not 0..100), and getTrust() always returns 0
        return vTrust >= 80 && legacyTrust >= 50;
    }
}
`,
    fixedSource: `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IMetagraph {
    function getVtrust(uint16 netuid, uint16 uid) external view returns (uint16);
    function getConsensus(uint16 netuid, uint16 uid) external view returns (uint16);
}

contract ValidatorGate {
    IMetagraph constant METAGRAPH = IMetagraph(0x0000000000000000000000000000000000000802);
    uint256 constant MIN_BPS = 8_000; // 80.00%

    function isTrustedValidator(uint16 netuid, uint16 uid) external view returns (bool) {
        uint16 vTrust = METAGRAPH.getVtrust(netuid, uid);
        uint16 consensus = METAGRAPH.getConsensus(netuid, uid);
        uint256 vTrustBps = (uint256(vTrust) * 10_000) / type(uint16).max;
        uint256 consensusBps = (uint256(consensus) * 10_000) / type(uint16).max;
        return vTrustBps >= MIN_BPS && consensusBps >= 5_000;
    }
}
`,
  },
];
