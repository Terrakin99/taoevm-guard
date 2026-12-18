import { useState } from "react";
import { PRECOMPILE_REGISTRY } from "@taoevm-guard/core";
import { PrecompileExplorerTab } from "./components/PrecompileExplorerTab";
import { SeamUtilitiesTab } from "./components/SeamUtilitiesTab";
import { SolidityGuardTab } from "./components/SolidityGuardTab";

type WorkbenchTab = "guard" | "explorer" | "seam";

export function App() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("guard");

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <h1 className="brand-title">TaoEVM Guard</h1>
            <span className="brand-sub">Subtensor EVM analyzer and precompile workbench</span>
          </div>

          <nav className="tab-nav" aria-label="Workbench sections">
            <button
              type="button"
              className={activeTab === "guard" ? "tab-btn active" : "tab-btn"}
              onClick={() => setActiveTab("guard")}
            >
              Solidity Guard
            </button>
            <button
              type="button"
              className={activeTab === "explorer" ? "tab-btn active" : "tab-btn"}
              onClick={() => setActiveTab("explorer")}
            >
              Precompile Explorer
            </button>
            <button
              type="button"
              className={activeTab === "seam" ? "tab-btn active" : "tab-btn"}
              onClick={() => setActiveTab("seam")}
            >
              Seam Utilities
            </button>
          </nav>

          <a
            className="repo-link mono"
            href="https://github.com/Terrakin99/taoevm-guard"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </header>

      <main className="main-container">
        {activeTab === "guard" && <SolidityGuardTab />}
        {activeTab === "explorer" && <PrecompileExplorerTab />}
        {activeTab === "seam" && <SeamUtilitiesTab />}
      </main>

      <footer className="footer">
        <div className="footer-inner mono">
          <span>
            Registry synced from {PRECOMPILE_REGISTRY.sourceRepo}@{PRECOMPILE_REGISTRY.commit.slice(0, 8)} (
            {PRECOMPILE_REGISTRY.subtensorPrecompiles} Subtensor 0x080x precompiles, {PRECOMPILE_REGISTRY.totalFunctions} ABI functions)
          </span>
          <span>Read-only · Zero wallet required</span>
        </div>
      </footer>
    </div>
  );
}
