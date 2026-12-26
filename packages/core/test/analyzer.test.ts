import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeSolidity,
  FIXTURE_CONTRACTS,
  PRECOMPILE_REGISTRY,
  RULES,
} from "../src/index.js";

describe("TaoEVM Guard Core Analyzer", () => {
  it("loads all 21 Subtensor 0x080x precompiles + 2 Substrate crypto precompiles from synced registry", () => {
    assert.equal(PRECOMPILE_REGISTRY.subtensorPrecompiles, 21);
    assert.equal(PRECOMPILE_REGISTRY.totalPrecompiles, 23);
    assert.ok(PRECOMPILE_REGISTRY.totalFunctions >= 300);
    assert.equal(RULES.length, 14);
  });

  it("analyzes all 4 flagship vulnerable fixtures and verifies 0 diagnostics on fixed versions", () => {
    for (const fixture of FIXTURE_CONTRACTS) {
      const vuln = analyzeSolidity(fixture.vulnerableSource, `${fixture.id}.sol`);
      const foundIds = new Set(vuln.diagnostics.map((d) => d.ruleId));
      for (const expectedId of fixture.expectedRuleIds) {
        assert.ok(
          foundIds.has(expectedId),
          `Fixture ${fixture.id}: expected rule ${expectedId}, got [${Array.from(foundIds).join(", ")}]`
        );
      }
      assert.ok(vuln.durationMs < 20, `Expected <20ms analysis time, got ${vuln.durationMs}ms`);

      const fixed = analyzeSolidity(fixture.fixedSource, `${fixture.id}.fixed.sol`);
      assert.equal(
        fixed.diagnostics.length,
        0,
        `Fixed fixture ${fixture.id} should have 0 diagnostics, got: ${JSON.stringify(fixed.diagnostics)}`
      );
    }
  });

  it("TAO001: flags msg.value passed to IStakingV2 without 1e9 scaling", () => {
    const code = `
      contract A {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f(bytes32 hk) external payable {
          S.addStakeLimit(hk, msg.value, 100, false, 1);
        }
      }
    `;
    const res = analyzeSolidity(code);
    assert.ok(res.diagnostics.some((d) => d.ruleId === "TAO001"));
  });

  it("TAO002 & TAO003: flags V1+V2 mixing (error) and standalone V1 (warning)", () => {
    const mixed = `
      contract M {
        address constant A = 0x0000000000000000000000000000000000000801;
        address constant B = 0x0000000000000000000000000000000000000805;
      }
    `;
    const v1Only = `
      contract V1 {
        address constant A = 0x0000000000000000000000000000000000000801;
      }
    `;
    assert.ok(analyzeSolidity(mixed).diagnostics.some((d) => d.ruleId === "TAO002"));
    assert.ok(analyzeSolidity(v1Only).diagnostics.some((d) => d.ruleId === "TAO003"));
  });

  it("TAO004: flags delegatecall to signed-dispatch precompile but allows read-only precompile", () => {
    const bad = `
      contract Bad {
        address constant S = 0x0000000000000000000000000000000000000805;
        function f(bytes calldata data) external {
          (bool ok, ) = S.delegatecall(data);
          require(ok);
        }
      }
    `;
    const okReadOnly = `
      contract Good {
        address constant M = 0x0000000000000000000000000000000000000802;
        function f(bytes calldata data) external {
          (bool ok, ) = M.delegatecall(data);
          require(ok);
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO004"));
    assert.ok(!analyzeSolidity(okReadOnly).diagnostics.some((d) => d.ruleId === "TAO004"));
  });

  it("TAO005: flags H160 address or SS58 string passed where bytes32 pubkey is required", () => {
    const badH160 = `
      contract Bad {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f(address user) external {
          S.addStakeLimit(user, 1000, 100, false, 1);
        }
      }
    `;
    const badSs58 = `
      contract Bad2 {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f() external {
          S.addStakeLimit("5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY", 1000, 100, false, 1);
        }
      }
    `;
    assert.ok(analyzeSolidity(badH160).diagnostics.some((d) => d.ruleId === "TAO005"));
    assert.ok(analyzeSolidity(badSs58).diagnostics.some((d) => d.ruleId === "TAO005"));
  });

  it("TAO006: flags unnormalized u16 metagraph score compared against percentage", () => {
    const bad = `
      contract Gate {
        IMetagraph constant M = IMetagraph(0x0000000000000000000000000000000000000802);
        function check(uint16 netuid, uint16 uid) external view returns (bool) {
          uint16 score = M.getIncentive(netuid, uid);
          return score > 75;
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO006"));
  });

  it("TAO007: flags unregistered 0x080x precompile address", () => {
    const bad = `
      contract Unknown {
        address constant BOGUS = 0x0000000000000000000000000000000000000899;
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO007"));
  });

  it("TAO008: flags unknown method or mismatched selector on precompile", () => {
    const badMethod = `
      contract BadMethod {
        IMetagraph constant M = IMetagraph(0x0000000000000000000000000000000000000802);
        function f() external view returns (uint16) {
          return M.nonExistentMethod(1);
        }
      }
    `;
    const badSelector = `
      contract BadSel {
        address constant M = 0x0000000000000000000000000000000000000802;
        function f() external view {
          (bool ok, ) = M.staticcall(abi.encodeWithSelector(0xdeadbeef, uint16(1)));
          require(ok);
        }
      }
    `;
    assert.ok(analyzeSolidity(badMethod).diagnostics.some((d) => d.ruleId === "TAO008"));
    assert.ok(analyzeSolidity(badSelector).diagnostics.some((d) => d.ruleId === "TAO008"));
  });

  it("TAO009: flags unchecked low-level precompile call return value", () => {
    const bad = `
      contract Unchecked {
        address constant M = 0x0000000000000000000000000000000000000802;
        function f() external view {
          M.staticcall(abi.encodeWithSignature("getUidCount(uint16)", uint16(1)));
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO009"));
  });

  it("TAO010: flags sending value to non-payable precompile method", () => {
    const bad = `
      contract BadVal {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f(bytes32 hk) external payable {
          S.addStakeBurn{value: msg.value}(hk, 1, 1000, false, 100);
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO010"));
  });

  it("TAO011: flags deprecated IMetagraph.getRank and getTrust", () => {
    const bad = `
      contract Dep {
        IMetagraph constant M = IMetagraph(0x0000000000000000000000000000000000000802);
        function f() external view returns (uint16) {
          return M.getRank(1, 0);
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO011"));
  });

  it("TAO012: flags unbounded slippage on IStakingV2.addStake for subnet > 0", () => {
    const bad = `
      contract Slip {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f(bytes32 hk, uint256 rao) external {
          S.addStake(hk, rao, 18);
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO012"));
  });

  it("TAO013: flags wei-to-rao dust truncation when msg.value % 1e9 is unchecked", () => {
    const bad = `
      contract Dust {
        function toRao() external payable returns (uint256) {
          return msg.value / 1e9;
        }
      }
    `;
    const good = `
      contract NoDust {
        function toRao() external payable returns (uint256) {
          require(msg.value % 1e9 == 0, "dust");
          return msg.value / 1e9;
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO013"));
    assert.ok(!analyzeSolidity(good).diagnostics.some((d) => d.ruleId === "TAO013"));
  });

  it("TAO014: flags zero-padding H160 to bytes32 instead of IAddressMapping", () => {
    const bad = `
      contract BadMap {
        function map(address a) external pure returns (bytes32) {
          return bytes32(uint256(uint160(a)));
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO014"));
  });

  it("ignores commented-out precompile code (zero false positives in comments)", () => {
    const commented = `
      // 0x0000000000000000000000000000000000000899
      /* STAKING.delegatecall(abi.encodeWithSelector(0xdeadbeef)); */
      contract Clean {
        uint256 public x = 1;
      }
    `;
    assert.equal(analyzeSolidity(commented).diagnostics.length, 0);
  });

  it("rule fix guidance for IAddressMapping passes TAO008 cleanly", () => {
    const guidanceSnippet = `
      interface IAddressMapping {
        function addressMapping(address target_address) external view returns (bytes32);
      }
      contract GoodMap {
        function map(address addr) external view returns (bytes32) {
          return IAddressMapping(0x000000000000000000000000000000000000080c).addressMapping(addr);
        }
      }
    `;
    const diags = analyzeSolidity(guidanceSnippet).diagnostics;
    assert.equal(diags.filter((d) => d.ruleId === "TAO008").length, 0);
  });

  it("TAO001: catches raw msg.value passed to lockStake / burnAlpha", () => {
    const bad = `
      contract BadLock {
        IStakingV2 constant S = IStakingV2(0x0000000000000000000000000000000000000805);
        function f(bytes32 hk) external payable {
          S.lockStake(hk, msg.value, 10);
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO001"));
  });

  it("TAO006: does not suppress warning when 65535 only appears in an unrelated check", () => {
    const bad = `
      contract BadScore {
        IMetagraph constant M = IMetagraph(0x0000000000000000000000000000000000000802);
        function f(uint16 n, uint16 u) external view returns (bool) {
          uint16 s = M.getVtrust(n, u);
          return s >= 80 && M.getConsensus(n, u) < 65535;
        }
      }
    `;
    assert.ok(analyzeSolidity(bad).diagnostics.some((d) => d.ruleId === "TAO006"));
  });
});
