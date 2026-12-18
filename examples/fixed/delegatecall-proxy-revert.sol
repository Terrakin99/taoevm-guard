// SPDX-License-Identifier: MIT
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
