// SPDX-License-Identifier: MIT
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
