import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findFunctionsByName, getPrecompileByAddress } from "../src/index.js";

const MAINNET_RPC = "https://lite.chain.opentensor.ai";
const METAGRAPH_ADDR = "0x0000000000000000000000000000000000000802";

describe("Live Subtensor Mainnet RPC Integration", () => {
  it("calls IMetagraph(0x0802).getUidCount(1) on https://lite.chain.opentensor.ai and gets real Mainnet data", async () => {
    const metagraph = getPrecompileByAddress(METAGRAPH_ADDR);
    assert.ok(metagraph, "IMetagraph 0x0802 must exist in registry");

    const fn = findFunctionsByName(metagraph, "getUidCount")[0];
    assert.ok(fn, "getUidCount must exist on IMetagraph ABI");

    // ABI-encode uint16(1) as 32-byte big-endian word
    const encodedNetuid = (1).toString(16).padStart(64, "0");
    const calldata = fn.selector + encodedNetuid;

    const res = await fetch(MAINNET_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_call",
        params: [{ to: METAGRAPH_ADDR, data: calldata }, "latest"],
      }),
    });

    assert.equal(res.status, 200, "Mainnet RPC should return HTTP 200");
    const json = (await res.json()) as { result?: string; error?: { message: string } };
    assert.ok(!json.error, `RPC returned error: ${json.error?.message}`);
    assert.ok(json.result && json.result.startsWith("0x") && json.result.length >= 66);

    const uidCount = BigInt(json.result);
    assert.ok(uidCount > 0n && uidCount <= 65535n, `Expected valid Subnet 1 UID count, got ${uidCount}`);
  });
});
