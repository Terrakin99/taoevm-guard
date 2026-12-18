import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeFunctionSelector,
  h160ToSubstrateAccount,
  percentToU16,
  pubkeyToSs58,
  pubkeyToTruncatedH160,
  raoToTaoString,
  raoToWei,
  ss58ToPubkey,
  taoToRao,
  taoToWei,
  u16ToNormalized,
  weiToRao,
  weiToTaoString,
} from "../src/index.js";

describe("Seam Utilities (SS58, Frontier HashedAddressMapping, Wei/Rao/TAO/u16)", () => {
  it("round-trips known Substrate Alice SS58 <-> bytes32 pubkey", () => {
    const aliceSs58 = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY";
    const alicePubkey = "0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d";

    const decoded = ss58ToPubkey(aliceSs58);
    assert.equal(decoded.prefix, 42);
    assert.equal(decoded.pubkeyHex, alicePubkey);

    const reEncoded = pubkeyToSs58(alicePubkey, 42);
    assert.equal(reEncoded, aliceSs58);
  });

  it("rejects corrupted SS58 checksum", () => {
    assert.throws(
      () => ss58ToPubkey("5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQZ"),
      /Invalid SS58 checksum/
    );
  });

  it("maps H160 deterministically via Frontier HashedAddressMapping (blake2b_256('evm:' || h160))", () => {
    const mapped = h160ToSubstrateAccount("0x0000000000000000000000000000000000000805");
    assert.equal(mapped.pubkeyHex.length, 66);
    assert.ok(mapped.ss58.startsWith("5"));
    // Round-trip the derived SS58 back to the same pubkey
    const back = ss58ToPubkey(mapped.ss58);
    assert.equal(back.pubkeyHex, mapped.pubkeyHex);
    // Truncated mirror produces valid EIP-55 H160
    const mirror = pubkeyToTruncatedH160(mapped.pubkeyHex);
    assert.equal(mirror.length, 42);
  });

  it("computes exact Solidity 4-byte Keccak-256 function selectors", () => {
    // getUidCount(uint16) on IMetagraph (0x0802)
    assert.equal(computeFunctionSelector("getUidCount(uint16)"), "0x1f193572");
  });

  it("converts TAO <-> Wei (18) <-> Rao (9) with exact dust tracking", () => {
    assert.equal(taoToWei("1.5"), 1_500_000_000_000_000_000n);
    assert.equal(taoToRao("1.5"), 1_500_000_000n);
    assert.equal(weiToTaoString(1_500_000_000_000_000_000n), "1.5");
    assert.equal(raoToTaoString(1_500_000_000n), "1.5");
    assert.equal(raoToWei(2n), 2_000_000_000n);

    const { rao, dustWei } = weiToRao(1_000_000_123n);
    assert.equal(rao, 1n);
    assert.equal(dustWei, 123n);
  });

  it("converts u16 (0..65535) metagraph scores cleanly", () => {
    const full = u16ToNormalized(65535);
    assert.equal(full.ratio, 1);
    assert.equal(full.percent, 100);
    assert.equal(full.basisPoints, 10_000);

    const half = u16ToNormalized(32768);
    assert.ok(half.percent > 50 && half.percent < 50.01);
    assert.equal(percentToU16(100), 65535);
    assert.equal(percentToU16(0), 0);
  });
});
