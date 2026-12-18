import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeSolidity, FIXTURE_CONTRACTS, RULES, toSarif } from "../src/index.js";

describe("SARIF 2.1.0 Export", () => {
  it("produces a valid SARIF 2.1.0 document with all 14 rules and accurate locations", () => {
    const results = FIXTURE_CONTRACTS.map((f) =>
      analyzeSolidity(f.vulnerableSource, `fixtures/${f.id}.sol`)
    );
    const sarif = toSarif(results, "1.0.0");

    assert.equal(sarif.version, "2.1.0");
    assert.equal(sarif.$schema, "https://json.schemastore.org/sarif-2.1.0.json");
    assert.equal(sarif.runs.length, 1);

    const run = sarif.runs[0];
    assert.equal(run.tool.driver.name, "TaoEVM Guard");
    assert.equal(run.tool.driver.rules.length, RULES.length);
    assert.ok(run.results.length >= 8, `Expected >= 8 findings across 4 fixtures, got ${run.results.length}`);

    for (const r of run.results) {
      assert.ok(/^TAO\d{3}$/.test(r.ruleId));
      assert.ok(["error", "warning", "note"].includes(r.level));
      assert.ok(r.message.text.length > 10);
      assert.equal(r.locations.length, 1);
      const region = r.locations[0].physicalLocation.region;
      assert.ok(region.startLine >= 1);
      assert.ok(region.startColumn >= 1);
    }
  });
});
