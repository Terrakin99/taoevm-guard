// SPDX-License-Identifier: MIT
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
