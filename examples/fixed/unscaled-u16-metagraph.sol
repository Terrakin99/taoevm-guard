// SPDX-License-Identifier: MIT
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
