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
