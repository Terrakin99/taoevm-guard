import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { FIXTURE_CONTRACTS } from "@taoevm-guard/core";

const CLI_BIN = path.resolve(import.meta.dirname, "../src/cli.js");

function invokeCli(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [CLI_BIN, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

describe("TaoEVM Guard CLI", () => {
  it("exits 1 on the 4 vulnerable fixtures and outputs valid JSON & SARIF", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "taoevm-vuln-"));
    try {
      for (const f of FIXTURE_CONTRACTS) {
        fs.writeFileSync(path.join(tmpDir, `${f.id}.sol`), f.vulnerableSource, "utf8");
      }

      const tableRun = invokeCli(["check", tmpDir]);
      assert.equal(tableRun.status, 1, "CLI must exit 1 when errors are present");
      assert.ok(tableRun.stdout.includes("TAO001"));
      assert.ok(tableRun.stdout.includes("TAO002"));
      assert.ok(tableRun.stdout.includes("TAO004"));
      assert.ok(tableRun.stdout.includes("TAO006"));

      const jsonRun = invokeCli(["check", tmpDir, "--format", "json"]);
      assert.equal(jsonRun.status, 1);
      const parsedJson = JSON.parse(jsonRun.stdout) as { results: Array<{ diagnostics: unknown[] }> };
      assert.equal(parsedJson.results.length, 4);

      const sarifRun = invokeCli(["check", tmpDir, "--format", "sarif"]);
      assert.equal(sarifRun.status, 1);
      const sarif = JSON.parse(sarifRun.stdout) as { version: string; runs: Array<{ results: unknown[] }> };
      assert.equal(sarif.version, "2.1.0");
      assert.ok(sarif.runs[0].results.length >= 8);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("exits 0 with 0 errors on the 4 fixed fixtures", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "taoevm-fixed-"));
    try {
      for (const f of FIXTURE_CONTRACTS) {
        fs.writeFileSync(path.join(tmpDir, `${f.id}.sol`), f.fixedSource, "utf8");
      }

      const run = invokeCli(["check", tmpDir, "--format", "json"]);
      assert.equal(run.status, 0, `Expected exit 0 on fixed fixtures, got ${run.status}: ${run.stdout}`);
      const parsed = JSON.parse(run.stdout) as { results: Array<{ errorCount: number; warningCount: number }> };
      assert.equal(parsed.results.length, 4);
      for (const r of parsed.results) {
        assert.equal(r.errorCount, 0);
        assert.equal(r.warningCount, 0);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("lists all 14 rules and 23 synced precompiles", () => {
    const rulesOut = invokeCli(["rules"]);
    assert.equal(rulesOut.status, 0);
    assert.ok(rulesOut.stdout.includes("TAO001"));
    assert.ok(rulesOut.stdout.includes("TAO014"));

    const preOut = invokeCli(["precompiles"]);
    assert.equal(preOut.status, 0);
    assert.ok(preOut.stdout.includes("0x0802"));
    assert.ok(preOut.stdout.includes("0x0805"));
    assert.ok(preOut.stdout.includes("0x0814"));
  });
});
