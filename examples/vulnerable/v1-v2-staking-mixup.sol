// SPDX-License-Identifier: MIT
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
