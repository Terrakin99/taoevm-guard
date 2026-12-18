import { useMemo, useState } from "react";
import {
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
} from "@taoevm-guard/core";

type AddrMode = "h160" | "ss58" | "bytes32";

export function SeamUtilitiesTab() {
  // 1. Address seam converter state
  const [addrMode, setAddrMode] = useState<AddrMode>("h160");
  const [addrInput, setAddrInput] = useState<string>("0x0000000000000000000000000000000000000805");
  const [ss58Prefix, setSs58Prefix] = useState<number>(42);

  const addrOutput = useMemo(() => {
    try {
      if (addrMode === "h160") {
        const res = h160ToSubstrateAccount(addrInput, ss58Prefix);
        return {
          ok: true as const,
          h160: res.h160Checksum,
          bytes32: res.pubkeyHex,
          ss58: res.ss58,
          note: "Deterministic Frontier HashedAddressMapping: blake2b_256('evm:' || h160).",
        };
      }
      if (addrMode === "ss58") {
        const res = ss58ToPubkey(addrInput);
        return {
          ok: true as const,
          h160: pubkeyToTruncatedH160(res.pubkeyHex),
          bytes32: res.pubkeyHex,
          ss58: pubkeyToSs58(res.pubkeyHex, res.prefix),
          note: `Decoded SS58 prefix ${res.prefix}. H160 shown is the 20-byte truncated mirror; EVM->Substrate mapping is one-way via HashedAddressMapping.`,
        };
      }
      const ss58 = pubkeyToSs58(addrInput, ss58Prefix);
      return {
        ok: true as const,
        h160: pubkeyToTruncatedH160(addrInput),
        bytes32: addrInput.trim().toLowerCase(),
        ss58,
        note: `Encoded with SS58 prefix ${ss58Prefix}. H160 shown is the 20-byte truncated mirror.`,
      };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  }, [addrMode, addrInput, ss58Prefix]);

  // 2. Unit converter state
  const [taoInput, setTaoInput] = useState<string>("1.25");
  const [weiInput, setWeiInput] = useState<string>("1250000000000000500");
  const [u16Input, setU16Input] = useState<string>("52428");

  const taoCalc = useMemo(() => {
    try {
      const wei = taoToWei(taoInput);
      const rao = taoToRao(taoInput);
      return { ok: true as const, wei: wei.toString(), rao: rao.toString() };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  }, [taoInput]);

  const weiCalc = useMemo(() => {
    try {
      const cleaned = weiInput.trim().replace(/_/g, "");
      if (!/^\d+$/.test(cleaned)) throw new Error("Enter a non-negative integer wei value");
      const wei = BigInt(cleaned);
      const { rao, dustWei } = weiToRao(wei);
      return {
        ok: true as const,
        tao: weiToTaoString(wei),
        rao: rao.toString(),
        dustWei: dustWei.toString(),
        exactWeiFromRao: raoToWei(rao).toString(),
        raoTao: raoToTaoString(rao),
      };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  }, [weiInput]);

  const u16Calc = useMemo(() => {
    try {
      const num = Number(u16Input.trim());
      const norm = u16ToNormalized(num);
      return {
        ok: true as const,
        percent: norm.percent.toFixed(4) + "%",
        bps: `${norm.basisPoints} bps`,
        ratio: norm.ratio.toFixed(6),
        roundTrip: percentToU16(norm.percent),
      };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  }, [u16Input]);

  return (
    <section className="workspace-section" aria-label="Bittensor Seam Utilities">
      <div className="split-workbench">
        <div className="pane">
          <div className="pane-header">
            <h2 className="pane-title">SS58, bytes32, and H160 mapping</h2>
            <span className="pane-meta mono">HashedAddressMapping</span>
          </div>

          <div className="form-stack">
            <div className="segmented-group" role="radiogroup" aria-label="Address input format">
              {(
                [
                  ["h160", "EVM H160"],
                  ["ss58", "Substrate SS58"],
                  ["bytes32", "bytes32 pubkey"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={addrMode === mode}
                  className={addrMode === mode ? "seg-item active" : "seg-item"}
                  onClick={() => {
                    setAddrMode(mode);
                    if (mode === "h160") setAddrInput("0x0000000000000000000000000000000000000805");
                    if (mode === "ss58") setAddrInput("5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY");
                    if (mode === "bytes32") {
                      setAddrInput("0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d");
                    }
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="field-group">
              <label htmlFor="addr-input" className="field-label">
                Input address or public key
              </label>
              <input
                id="addr-input"
                className="text-input mono"
                value={addrInput}
                onChange={(e) => setAddrInput(e.target.value)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="ss58-prefix" className="field-label">
                SS58 network prefix (42 for Bittensor)
              </label>
              <input
                id="ss58-prefix"
                type="number"
                min={0}
                max={16383}
                className="text-input mono"
                value={ss58Prefix}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "") return;
                  const num = Number(val);
                  if (Number.isInteger(num) && num >= 0 && num <= 16383) {
                    setSs58Prefix(num);
                  }
                }}
              />
            </div>

            {addrOutput.ok ? (
              <table className="data-table">
                <tbody>
                  <tr>
                    <td>SS58</td>
                    <td className="mono break-all">{addrOutput.ss58}</td>
                  </tr>
                  <tr>
                    <td>bytes32</td>
                    <td className="mono break-all">{addrOutput.bytes32}</td>
                  </tr>
                  <tr>
                    <td>H160</td>
                    <td className="mono break-all">{addrOutput.h160}</td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <div className="error-box mono">{addrOutput.error}</div>
            )}

            {addrOutput.ok && <p className="muted-copy">{addrOutput.note}</p>}
          </div>
        </div>

        <div className="pane">
          <div className="pane-header">
            <h2 className="pane-title">TAO, Wei, Rao, and u16 units</h2>
            <span className="pane-meta mono">1 TAO = 1e18 wei = 1e9 rao</span>
          </div>

          <div className="form-stack">
            <div className="field-group">
              <label htmlFor="tao-input" className="field-label">
                TAO amount
              </label>
              <input
                id="tao-input"
                className="text-input mono"
                value={taoInput}
                onChange={(e) => setTaoInput(e.target.value)}
              />
              {taoCalc.ok ? (
                <div className="kv-inline mono">
                  <span>Wei (18 dec): {taoCalc.wei}</span>
                  <span>Rao (9 dec): {taoCalc.rao}</span>
                </div>
              ) : (
                <div className="error-box mono">{taoCalc.error}</div>
              )}
            </div>

            <hr className="hairline" />

            <div className="field-group">
              <label htmlFor="wei-input" className="field-label">
                Wei to Rao dust inspector (detects msg.value % 1e9 loss)
              </label>
              <input
                id="wei-input"
                className="text-input mono"
                value={weiInput}
                onChange={(e) => setWeiInput(e.target.value)}
              />
              {weiCalc.ok ? (
                <div className="kv-inline mono">
                  <span>Rao (floor): {weiCalc.rao} ({weiCalc.raoTao} TAO)</span>
                  <span className={weiCalc.dustWei !== "0" ? "text-warn" : "text-pass"}>
                    Sub-rao dust (wei % 1e9): {weiCalc.dustWei} wei
                  </span>
                </div>
              ) : (
                <div className="error-box mono">{weiCalc.error}</div>
              )}
            </div>

            <hr className="hairline" />

            <div className="field-group">
              <label htmlFor="u16-input" className="field-label">
                Metagraph u16 score (0 to 65535)
              </label>
              <input
                id="u16-input"
                className="text-input mono"
                value={u16Input}
                onChange={(e) => setU16Input(e.target.value)}
              />
              {u16Calc.ok ? (
                <div className="kv-inline mono">
                  <span>Percent: {u16Calc.percent} ({u16Calc.bps})</span>
                  <span>Ratio: {u16Calc.ratio}</span>
                </div>
              ) : (
                <div className="error-box mono">{u16Calc.error}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
