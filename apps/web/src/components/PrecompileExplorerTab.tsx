import { useEffect, useMemo, useState } from "react";
import { PRECOMPILE_REGISTRY, type PrecompileEntry, type PrecompileFunction } from "@taoevm-guard/core";
import {
  decodeFunctionResult,
  encodeFunctionCall,
  isSimpleSupportedInput,
  type DecodedOutputItem,
} from "../lib/abiCodec";
import { executeReadRpc, NETWORK_INFO, type SubtensorNetwork } from "../lib/rpcClient";

interface QuickPreset {
  id: string;
  label: string;
  address: string;
  fnName: string;
  args: string[];
}

const PRESETS: QuickPreset[] = [
  {
    id: "metagraph-uid-count",
    label: "IMetagraph(0x0802).getUidCount(1)",
    address: "0x0000000000000000000000000000000000000802",
    fnName: "getUidCount",
    args: ["1"],
  },
  {
    id: "address-mapping-staking",
    label: "IAddressMapping(0x080c).addressMapping(0x0805)",
    address: "0x000000000000000000000000000000000000080c",
    fnName: "addressMapping",
    args: ["0x0000000000000000000000000000000000000805"],
  },
  {
    id: "timestamp-now",
    label: "ITimestamp(0x0811).getTimestamp()",
    address: "0x0000000000000000000000000000000000000811",
    fnName: "getTimestamp",
    args: [],
  },
  {
    id: "runtime-chain-id",
    label: "IRuntimeConfiguration(0x0812).getEvmChainId()",
    address: "0x0000000000000000000000000000000000000812",
    fnName: "getEvmChainId",
    args: [],
  },
];

export function PrecompileExplorerTab() {
  const [network, setNetwork] = useState<SubtensorNetwork>("mainnet");
  const [selectedAddr, setSelectedAddr] = useState<string>(PRESETS[0].address);
  const [selectedSig, setSelectedSig] = useState<string>("getUidCount(uint16)");
  const [argValues, setArgValues] = useState<string[]>(["1"]);

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rawResult, setRawResult] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<DecodedOutputItem[]>([]);
  const [callMeta, setCallMeta] = useState<{ endpoint: string; latencyMs: number; viaProxy: boolean } | null>(null);
  const [calldataPreview, setCalldataPreview] = useState<string>("");

  const precompile: PrecompileEntry = useMemo(
    () =>
      PRECOMPILE_REGISTRY.precompiles.find((p) => p.address === selectedAddr) ??
      PRECOMPILE_REGISTRY.precompiles[0],
    [selectedAddr]
  );

  const readFunctions: PrecompileFunction[] = useMemo(
    () =>
      precompile.functions.filter(
        (f) =>
          (f.stateMutability === "view" || f.stateMutability === "pure") &&
          f.inputs.every((inp) => isSimpleSupportedInput(inp.type))
      ),
    [precompile]
  );

  const activeFn: PrecompileFunction | undefined = useMemo(
    () => readFunctions.find((f) => f.signature === selectedSig) ?? readFunctions[0],
    [readFunctions, selectedSig]
  );

  function applyPreset(preset: QuickPreset) {
    setSelectedAddr(preset.address);
    const target = PRECOMPILE_REGISTRY.precompiles.find((p) => p.address === preset.address);
    const fn = target?.functions.find((f) => f.name === preset.fnName);
    if (fn) {
      setSelectedSig(fn.signature);
      setArgValues(preset.args);
      void runCall(network, preset.address, fn, preset.args);
    }
  }

  function handlePrecompileChange(nextAddr: string) {
    setSelectedAddr(nextAddr);
    const target = PRECOMPILE_REGISTRY.precompiles.find((p) => p.address === nextAddr);
    const firstRead = target?.functions.find(
      (f) =>
        (f.stateMutability === "view" || f.stateMutability === "pure") &&
        f.inputs.every((inp) => isSimpleSupportedInput(inp.type))
    );
    if (firstRead) {
      setSelectedSig(firstRead.signature);
      setArgValues(firstRead.inputs.map((inp) => (inp.type.startsWith("uint") ? "1" : "")));
    } else {
      setSelectedSig("");
      setArgValues([]);
    }
    setErrorMsg(null);
    setRawResult(null);
    setDecoded([]);
  }

  function handleFunctionChange(sig: string) {
    setSelectedSig(sig);
    const fn = readFunctions.find((f) => f.signature === sig);
    if (fn) {
      setArgValues(fn.inputs.map((inp) => (inp.type.startsWith("uint") ? "1" : "")));
    }
    setErrorMsg(null);
    setRawResult(null);
    setDecoded([]);
  }

  async function runCall(
    targetNet: SubtensorNetwork,
    toAddr: string,
    fn: PrecompileFunction | undefined,
    args: string[]
  ) {
    if (!fn) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = encodeFunctionCall(fn, args);
      setCalldataPreview(data);
      const outcome = await executeReadRpc(targetNet, "eth_call", [
        { to: toAddr, data },
        "latest",
      ]);
      setRawResult(outcome.result);
      setDecoded(decodeFunctionResult(fn.outputs, outcome.result));
      setCallMeta({
        endpoint: outcome.endpoint,
        latencyMs: outcome.latencyMs,
        viaProxy: outcome.viaProxy,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setRawResult(null);
      setDecoded([]);
    } finally {
      setLoading(false);
    }
  }

  // Run the default live Mainnet IMetagraph(0x0802).getUidCount(1) call on first open
  useEffect(() => {
    void runCall("mainnet", PRESETS[0].address, activeFn, ["1"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="workspace-section" aria-label="Live Precompile Explorer">
      <div className="section-toolbar">
        <div className="toolbar-left">
          <div className="segmented-group" role="radiogroup" aria-label="Subtensor network">
            {(["mainnet", "testnet"] as SubtensorNetwork[]).map((net) => (
              <button
                key={net}
                type="button"
                role="radio"
                aria-checked={network === net}
                className={network === net ? "seg-item active" : "seg-item"}
                onClick={() => {
                  setNetwork(net);
                  setErrorMsg(null);
                  setRawResult(null);
                  setDecoded([]);
                  setCallMeta(null);
                  if (activeFn) {
                    void runCall(net, selectedAddr, activeFn, argValues);
                  }
                }}
              >
                {NETWORK_INFO[net].label}
              </button>
            ))}
          </div>
        </div>

        <div className="toolbar-left">
          <label htmlFor="preset-select" className="field-label">
            Quick read preset
          </label>
          <select
            id="preset-select"
            className="select-control mono"
            defaultValue={PRESETS[0].id}
            onChange={(e) => {
              const p = PRESETS.find((item) => item.id === e.target.value);
              if (p) applyPreset(p);
            }}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="split-workbench">
        <div className="pane">
          <div className="pane-header">
            <h2 className="pane-title">Read-only precompile call</h2>
            <span className="pane-meta mono">
              Zero wallet · {PRECOMPILE_REGISTRY.totalPrecompiles} synced
            </span>
          </div>

          <div className="form-stack">
            <div className="field-group">
              <label htmlFor="precompile-select" className="field-label">
                Precompile contract
              </label>
              <select
                id="precompile-select"
                className="select-control mono full-width"
                value={selectedAddr}
                onChange={(e) => handlePrecompileChange(e.target.value)}
              >
                {PRECOMPILE_REGISTRY.precompiles.map((p) => (
                  <option key={p.address} value={p.address}>
                    {p.shortAddress} · {p.interfaceName} ({p.functionCount} fn)
                  </option>
                ))}
              </select>
            </div>

            <div className="meta-strip mono">
              <span>Address: {precompile.address}</span>
              <span>
                Foreign frame (DELEGATECALL):{" "}
                {precompile.acceptsForeignFrame ? "Allowed (read-only)" : "Blocked (reverts)"}
              </span>
            </div>

            {readFunctions.length === 0 ? (
              <p className="muted-copy">
                No simple view/pure ABI functions are exposed on {precompile.interfaceName}. Select
                IMetagraph (0x0802), ISubnet (0x0803), ITimestamp (0x0811), or IRuntimeConfiguration
                (0x0812) for live zero-key reads.
              </p>
            ) : (
              <>
                <div className="field-group">
                  <label htmlFor="fn-select" className="field-label">
                    View function ({readFunctions.length} available)
                  </label>
                  <select
                    id="fn-select"
                    className="select-control mono full-width"
                    value={activeFn?.signature ?? ""}
                    onChange={(e) => handleFunctionChange(e.target.value)}
                  >
                    {readFunctions.map((fn) => (
                      <option key={fn.signature} value={fn.signature}>
                        {fn.signature} ({fn.selector})
                      </option>
                    ))}
                  </select>
                </div>

                {activeFn && activeFn.inputs.length > 0 && (
                  <div className="inputs-grid">
                    {activeFn.inputs.map((inp, idx) => (
                      <div key={`${inp.name}-${idx}`} className="field-group">
                        <label htmlFor={`arg-${idx}`} className="field-label mono">
                          {inp.name || `arg${idx}`} ({inp.type})
                        </label>
                        <input
                          id={`arg-${idx}`}
                          className="text-input mono"
                          value={argValues[idx] ?? ""}
                          onChange={(e) => {
                            const next = [...argValues];
                            next[idx] = e.target.value;
                            setArgValues(next);
                          }}
                          placeholder={inp.type === "bytes32" ? "0x..." : "1"}
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={loading}
                    onClick={() => void runCall(network, precompile.address, activeFn, argValues)}
                  >
                    {loading ? "Calling RPC..." : "Run eth_call"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="pane">
          <div className="pane-header">
            <h2 className="pane-title">Live RPC response</h2>
            <span className="pane-meta mono">
              {callMeta
                ? `${callMeta.latencyMs} ms · ${callMeta.viaProxy ? "/api/rpc (20s cache)" : "direct RPC"}`
                : NETWORK_INFO[network].rpcUrl}
            </span>
          </div>

          <div className="form-stack">
            {errorMsg && <div className="error-box mono">{errorMsg}</div>}

            {decoded.length > 0 && (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Output</th>
                    <th>Type</th>
                    <th>Decoded value</th>
                  </tr>
                </thead>
                <tbody>
                  {decoded.map((item, idx) => (
                    <tr key={idx}>
                      <td className="mono">{item.name}</td>
                      <td className="mono">{item.type}</td>
                      <td className="mono result-value">{item.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {calldataPreview && (
              <div className="field-group">
                <span className="field-label">Encoded calldata</span>
                <code className="code-block mono">{calldataPreview}</code>
              </div>
            )}

            {rawResult && (
              <div className="field-group">
                <span className="field-label">Raw hex result</span>
                <code className="code-block mono">{rawResult}</code>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
