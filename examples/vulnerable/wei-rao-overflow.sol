// SPDX-License-Identifier: MIT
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
