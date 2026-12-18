#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  analyzeSolidity,
  PRECOMPILE_REGISTRY,
  RULES,
  toSarif,
  type AnalysisResult,
} from "@taoevm-guard/core";

const VERSION = "1.0.0";

type OutputFormat = "table" | "json" | "sarif";

function printHelp(): void {
  console.log(`taoevm-guard v${VERSION} — Subtensor EVM Solidity Static Analyzer

Usage:
  taoevm-guard check <path> [--format table|json|sarif] [--fail-on-warning]
  taoevm-guard rules
  taoevm-guard precompiles
  taoevm-guard --help

Options:
  --format <fmt>      Output format: table (default), json, or sarif
  --fail-on-warning   Exit with code 1 on warnings as well as errors
  -h, --help          Show this help message
  -v, --version       Print version
`);
}

function collectSolidityFiles(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Path not found: ${targetPath}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return [resolved];
  }
  const out: string[] = [];
  const skipDirs = new Set(["node_modules", ".git", "dist", "out", "cache", "artifacts", "lib"]);

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walk(path.join(dir, entry.name));
      } else if (entry.isFile() && entry.name.endsWith(".sol")) {
        out.push(path.join(dir, entry.name));
      }
    }
  }
  walk(resolved);
  out.sort();
  return out;
}

function renderTable(results: AnalysisResult[], cwd: string): string {
  const lines: string[] = [];
  let totalErrors = 0;
  let totalWarnings = 0;
  let totalMs = 0;

  for (const res of results) {
    totalErrors += res.errorCount;
    totalWarnings += res.warningCount;
    totalMs += res.durationMs;
    const rel = path.relative(cwd, res.file).replace(/\\/g, "/") || res.file;
    if (res.diagnostics.length === 0) {
      lines.push(`PASS  ${rel}  (0 issues, ${res.durationMs.toFixed(1)}ms)`);
      continue;
    }
    lines.push(`\n${rel} (${res.errorCount} error(s), ${res.warningCount} warning(s), ${res.durationMs.toFixed(1)}ms)`);
    lines.push("  Rule    Severity  Line:Col  Message");
    lines.push("  ------  --------  --------  ------------------------------------------------");
    for (const d of res.diagnostics) {
      const loc = `${d.line}:${d.column}`.padEnd(8);
      const sev = d.severity.toUpperCase().padEnd(8);
      lines.push(`  ${d.ruleId}  ${sev}  ${loc}  ${d.message}`);
      lines.push(`                              Fix: ${d.suggestion}`);
    }
  }

  lines.push("");
  lines.push(
    `Checked ${results.length} file(s) in ${totalMs.toFixed(1)}ms: ${totalErrors} error(s), ${totalWarnings} warning(s).`
  );
  return lines.join("\n");
}

export function runCli(argv: string[]): number {
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    printHelp();
    return 0;
  }
  if (argv.includes("-v") || argv.includes("--version")) {
    console.log(VERSION);
    return 0;
  }

  const command = argv[0];

  if (command === "rules") {
    for (const r of RULES) {
      console.log(`${r.id}  ${r.severity.toUpperCase().padEnd(7)}  ${r.title}`);
    }
    return 0;
  }

  if (command === "precompiles") {
    console.log(
      `Synced from ${PRECOMPILE_REGISTRY.sourceRepo}@${PRECOMPILE_REGISTRY.commit.slice(0, 10)} (${PRECOMPILE_REGISTRY.totalPrecompiles} precompiles, ${PRECOMPILE_REGISTRY.totalFunctions} ABI functions):`
    );
    for (const p of PRECOMPILE_REGISTRY.precompiles) {
      const frame = p.acceptsForeignFrame ? "read-only/foreign-ok" : "signed-dispatch     ";
      console.log(`  ${p.shortAddress}  ${p.interfaceName.padEnd(26)}  ${frame}  ${p.functionCount} fn`);
    }
    return 0;
  }

  if (command !== "check") {
    console.error(`Unknown command: ${command}. Run \`taoevm-guard --help\` for usage.`);
    return 2;
  }

  let targetPath: string | null = null;
  let format: OutputFormat = "table";
  let failOnWarning = false;

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--format") {
      const fmt = argv[++i] as OutputFormat | undefined;
      if (!fmt || !["table", "json", "sarif"].includes(fmt)) {
        console.error(`Invalid or missing --format value. Use table, json, or sarif.`);
        return 2;
      }
      format = fmt;
    } else if (arg === "--fail-on-warning") {
      failOnWarning = true;
    } else if (!arg.startsWith("-") && !targetPath) {
      targetPath = arg;
    }
  }

  if (!targetPath) {
    console.error("Missing <path> argument. Example: taoevm-guard check ./src");
    return 2;
  }

  let files: string[];
  try {
    files = collectSolidityFiles(targetPath);
  } catch (err) {
    console.error((err as Error).message);
    return 2;
  }

  if (files.length === 0) {
    if (format === "json") {
      console.log(JSON.stringify({ version: VERSION, results: [] }, null, 2));
    } else if (format === "sarif") {
      console.log(JSON.stringify(toSarif([], VERSION), null, 2));
    } else {
      console.error(`No .sol files found under ${targetPath}`);
    }
    return 0;
  }

  const cwd = process.cwd();
  const results = files.map((file) => {
    const source = fs.readFileSync(file, "utf8");
    const displayPath = path.relative(cwd, file).replace(/\\/g, "/") || file;
    return analyzeSolidity(source, displayPath);
  });

  if (format === "json") {
    console.log(JSON.stringify({ version: VERSION, results }, null, 2));
  } else if (format === "sarif") {
    console.log(JSON.stringify(toSarif(results, VERSION), null, 2));
  } else {
    console.log(renderTable(results, cwd));
  }

  const totalErrors = results.reduce((sum, r) => sum + r.errorCount, 0);
  const totalWarnings = results.reduce((sum, r) => sum + r.warningCount, 0);
  if (totalErrors > 0 || (failOnWarning && totalWarnings > 0)) {
    return 1;
  }
  return 0;
}

// Run when invoked directly
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith("cli.js") || process.argv[1].endsWith("taoevm-guard"));
if (isMain) {
  const code = runCli(process.argv.slice(2));
  process.exit(code);
}
