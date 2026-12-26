import { useMemo, useState } from "react";
import { analyzeSolidity, FIXTURE_CONTRACTS, PRECOMPILE_REGISTRY, RULES } from "@taoevm-guard/core";

const CI_SNIPPET = `name: TaoEVM Guard
on: [push, pull_request]
jobs:
  guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: "22" }
      - name: Install TaoEVM Guard CLI
        run: |
          git clone --depth 1 https://github.com/Terrakin99/taoevm-guard.git /tmp/taoevm-guard
          npm --prefix /tmp/taoevm-guard ci
          npm --prefix /tmp/taoevm-guard --workspace @taoevm-guard/core run build
          npm --prefix /tmp/taoevm-guard --workspace @taoevm-guard/cli run build
      - name: Scan Solidity contracts
        run: node /tmp/taoevm-guard/packages/cli/dist/src/cli.js check ./src --format sarif > taoevm-guard.sarif`;

interface DiffLine {
  kind: "same" | "removed" | "added";
  text: string;
}

function computeSimpleDiff(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: "removed", text: a[i] });
      i++;
    } else {
      out.push({ kind: "added", text: b[j] });
      j++;
    }
  }
  while (i < m) out.push({ kind: "removed", text: a[i++] });
  while (j < n) out.push({ kind: "added", text: b[j++] });
  return out;
}

export function SolidityGuardTab() {
  const [selectedId, setSelectedId] = useState<string>(FIXTURE_CONTRACTS[0].id);
  const [source, setSource] = useState<string>(FIXTURE_CONTRACTS[0].vulnerableSource);
  const [fixApplied, setFixApplied] = useState<boolean>(false);
  const [showDiff, setShowDiff] = useState<boolean>(false);
  const [showCi, setShowCi] = useState<boolean>(false);
  const [copiedCi, setCopiedCi] = useState<boolean>(false);

  const activeFixture = useMemo(
    () => FIXTURE_CONTRACTS.find((f) => f.id === selectedId) ?? FIXTURE_CONTRACTS[0],
    [selectedId]
  );

  const analysis = useMemo(
    () => analyzeSolidity(source, `${activeFixture.id}.sol`),
    [source, activeFixture.id]
  );

  const diffLines = useMemo(
    () => computeSimpleDiff(activeFixture.vulnerableSource, activeFixture.fixedSource),
    [activeFixture]
  );

  function selectFixture(id: string) {
    const next = FIXTURE_CONTRACTS.find((f) => f.id === id) ?? FIXTURE_CONTRACTS[0];
    setSelectedId(next.id);
    setSource(next.vulnerableSource);
    setFixApplied(false);
    setShowDiff(false);
  }

  function toggleFix() {
    if (fixApplied) {
      setSource(activeFixture.vulnerableSource);
      setFixApplied(false);
    } else {
      setSource(activeFixture.fixedSource);
      setFixApplied(true);
    }
  }

  async function copyCiSnippet() {
    try {
      await navigator.clipboard.writeText(CI_SNIPPET);
      setCopiedCi(true);
      setTimeout(() => setCopiedCi(false), 1800);
    } catch {
      setCopiedCi(false);
    }
  }

  return (
    <section className="workspace-section" aria-label="Solidity Guard static analyzer">
      <div className="section-toolbar">
        <div className="toolbar-left">
          <label htmlFor="fixture-select" className="field-label">
            Contract fixture
          </label>
          <select
            id="fixture-select"
            className="select-control"
            value={selectedId}
            onChange={(e) => selectFixture(e.target.value)}
          >
            {FIXTURE_CONTRACTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="toolbar-actions">
          <label className="toggle-control">
            <input
              type="checkbox"
              checked={showDiff}
              onChange={(e) => setShowDiff(e.target.checked)}
            />
            <span>Show fix diff</span>
          </label>

          <button type="button" className="btn-primary" onClick={toggleFix}>
            {fixApplied ? "Restore vulnerable code" : "Apply Fix"}
          </button>
        </div>
      </div>

      <p className="fixture-summary">{activeFixture.summary}</p>

      <div className="split-workbench">
        <div className="pane editor-pane">
          <div className="pane-header">
            <h2 className="pane-title">
              {showDiff ? "Fix diff preview" : `${activeFixture.id}.sol`}
            </h2>
            <span className="pane-meta mono">
              {analysis.durationMs.toFixed(2)} ms · {RULES.length} rules ·{" "}
              {PRECOMPILE_REGISTRY.subtensorPrecompiles} precompiles
            </span>
          </div>

          {showDiff ? (
            <div className="diff-view mono" role="region" aria-label="Vulnerable versus fixed diff">
              {diffLines.map((line, idx) => (
                <div key={idx} className={`diff-line diff-${line.kind}`}>
                  <span className="diff-marker">
                    {line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}
                  </span>
                  <span>{line.text || " "}</span>
                </div>
              ))}
            </div>
          ) : (
            <textarea
              className="code-editor mono"
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setFixApplied(e.target.value === activeFixture.fixedSource);
              }}
              spellCheck={false}
              aria-label="Solidity source code editor"
            />
          )}
        </div>

        <div className="pane diagnostics-pane">
          <div className="pane-header">
            <h2 className="pane-title">Diagnostics</h2>
            <span className="pane-meta mono">
              {analysis.errorCount} error(s), {analysis.warningCount} warning(s)
            </span>
          </div>

          <div className="diagnostics-body">
            {analysis.diagnostics.length === 0 ? (
              <div className="empty-pass">
                <p className="pass-heading">No Subtensor EVM issues found</p>
                <p className="muted-copy">
                  All {RULES.length} Bittensor rules passed against the pinned{" "}
                  <span className="mono">opentensor/subtensor</span> precompile registry.
                </p>
              </div>
            ) : (
              <ul className="diag-list">
                {analysis.diagnostics.map((d, i) => (
                  <li key={`${d.ruleId}-${d.line}-${i}`} className="diag-item">
                    <div className="diag-top">
                      <span className={`status-cell status-${d.severity}`}>
                        {d.severity}
                      </span>
                      <span className="mono diag-rule">{d.ruleId}</span>
                      <span className="diag-title">{d.title}</span>
                      <span className="mono diag-loc">
                        L{d.line}:{d.column}
                      </span>
                    </div>
                    <p className="diag-msg">{d.message}</p>
                    <p className="diag-fix">
                      <strong>Fix:</strong> {d.suggestion}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            <div className="ci-drawer">
              <button
                type="button"
                className="text-toggle"
                onClick={() => setShowCi((v) => !v)}
              >
                {showCi ? "Hide GitHub Actions CI workflow" : "Show GitHub Actions CI workflow"}
              </button>
              {showCi && (
                <div className="ci-box">
                  <pre className="mono ci-code">{CI_SNIPPET}</pre>
                  <button type="button" className="btn-secondary" onClick={copyCiSnippet}>
                    {copiedCi ? "Copied workflow YAML" : "Copy workflow YAML"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
