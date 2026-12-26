import {
  findFunctionBySelector,
  findFunctionsByName,
  getPrecompileByAddress,
  isSubtensorAddressRange,
  normalizeHexAddress,
} from "./registry.js";
import { RULE_MAP } from "./rules.js";
import { computeFunctionSelector } from "./seam.js";
import type { AnalysisResult, Diagnostic, PrecompileEntry } from "./types.js";

const RAO_FUNCTIONS = new Set([
  "addStake",
  "addStakeLimit",
  "addStakeBurn",
  "lockStake",
  "removeStake",
  "removeStakeLimit",
  "removeStakeFull",
  "moveStake",
  "moveStakeLimit",
  "transferStake",
  "swapStake",
  "swapStakeLimit",
  "simSwapTaoForAlpha",
  "burnAlpha",
  "recycleAlpha",
  "addCollateral",
  "mintGamma",
  "mintGammaWithStake",
  "simMintGamma",
  "depositGamma",
  "withdrawGamma",
  "contribute",
]);

const SLIPPAGE_UNBOUNDED_FUNCTIONS = new Set(["addStake", "removeStake", "swapStake", "moveStake"]);

const METAGRAPH_U16_SCORE_FUNCTIONS = new Set([
  "getVtrust",
  "getConsensus",
  "getIncentive",
  "getDividends",
  "getEmission",
  "getTrust",
  "getRank",
]);

const PUBKEY_PARAM_FUNCTIONS = new Set([
  "addStake",
  "addStakeLimit",
  "removeStake",
  "removeStakeLimit",
  "moveStake",
  "transferStake",
  "swapStake",
  "transfer",
  "transferKeepAlive",
  "getStake",
  "getUid",
  "isNetworkMember",
  "getDelegate",
]);

const STAKING_V1_ADDR = "0x0000000000000000000000000000000000000801";
const STAKING_V2_ADDR = "0x0000000000000000000000000000000000000805";

/**
 * Replace // and /* ... *\/ comments with spaces while preserving line breaks and offsets.
 */
function stripCommentsPreserveLayout(source: string): string {
  const chars = Array.from(source);
  const len = chars.length;
  let i = 0;
  let inSingle = false;
  let inDouble = false;

  while (i < len) {
    const ch = chars[i];
    const next = i + 1 < len ? chars[i + 1] : "";

    if (!inSingle && !inDouble && ch === "/" && next === "/") {
      while (i < len && chars[i] !== "\n") {
        if (chars[i] !== "\r") chars[i] = " ";
        i++;
      }
      continue;
    }

    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      chars[i] = " ";
      chars[i + 1] = " ";
      i += 2;
      while (i < len) {
        if (chars[i] === "*" && i + 1 < len && chars[i + 1] === "/") {
          chars[i] = " ";
          chars[i + 1] = " ";
          i += 2;
          break;
        }
        if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
        i++;
      }
      continue;
    }

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
    } else if (ch === "\\" && (inSingle || inDouble)) {
      i += 2;
      continue;
    }
    i++;
  }

  return chars.join("");
}

function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\n") starts.push(i + 1);
  }
  return starts;
}

function offsetToLineCol(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) lo = mid + 1;
    else hi = mid - 1;
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx] + 1,
  };
}

function extractBalancedParens(text: string, openParenIdx: number): { content: string; endIdx: number } | null {
  if (text[openParenIdx] !== "(") return null;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = openParenIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && (inSingle || inDouble)) {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          return { content: text.slice(openParenIdx + 1, i), endIdx: i };
        }
      }
    }
  }
  return null;
}

function splitTopLevelArgs(argStr: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let start = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "\\" && (inSingle || inDouble)) {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "(" || ch === "[" || ch === "{") depth++;
      else if (ch === ")" || ch === "]" || ch === "}") depth--;
      else if (ch === "," && depth === 0) {
        args.push(argStr.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = argStr.slice(start).trim();
  if (tail) args.push(tail);
  return args;
}

function parseAddressLiteral(expr: string): string | null {
  const trimmed = expr.trim();
  const m = trimmed.match(/^(?:payable\s*\(\s*)?(?:address\s*\(\s*)?(0x[0-9a-fA-F]{3,40})\s*\)?\s*\)?$/);
  if (!m) return null;
  return normalizeHexAddress(m[1]);
}

export function analyzeSolidity(source: string, file = "Contract.sol"): AnalysisResult {
  const startTime = performance.now();
  const clean = stripCommentsPreserveLayout(source);
  const rawLines = source.split(/\r?\n/);
  const lineStarts = buildLineStarts(source);

  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  const precompilesReferenced = new Set<string>();

  function addDiagnostic(
    ruleId: string,
    offset: number,
    length: number,
    customMessage?: string,
    customSuggestion?: string
  ) {
    const rule = RULE_MAP.get(ruleId);
    if (!rule) return;
    const start = offsetToLineCol(lineStarts, offset);
    const end = offsetToLineCol(lineStarts, Math.min(source.length, offset + Math.max(1, length)));
    const dedupKey = `${ruleId}:${start.line}`;
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    diagnostics.push({
      ruleId: rule.id,
      severity: rule.severity,
      title: rule.title,
      message: customMessage ?? rule.summary,
      suggestion: customSuggestion ?? rule.fixGuidance,
      file,
      line: start.line,
      column: start.column,
      endLine: end.line,
      endColumn: end.column,
      snippet: (rawLines[start.line - 1] ?? "").trim(),
    });
  }

  // 1. Resolve variable/constant aliases mapped to precompile addresses
  // Matches:
  //   address constant STAKING = 0x000...0805;
  //   IStakingV2 constant STAKING = IStakingV2(0x000...0805);
  //   address public stakingAddr = address(0x0805);
  const varToAddress = new Map<string, string>();
  const varDeclRegex =
    /\b(?:address(?:\s+payable)?|I[A-Za-z0-9_]+)\s+(?:(?:public|private|internal|constant|immutable)\s+)*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/g;

  for (const m of clean.matchAll(varDeclRegex)) {
    const varName = m[1];
    const rhs = m[2].trim();
    const directAddr = parseAddressLiteral(rhs);
    if (directAddr) {
      varToAddress.set(varName, directAddr);
      continue;
    }
    const castMatch = rhs.match(/^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*([^)]+)\s*\)$/);
    if (castMatch) {
      const inner = parseAddressLiteral(castMatch[1]) ?? varToAddress.get(castMatch[1].trim());
      if (inner) varToAddress.set(varName, inner);
    }
  }

  // Also track typed variables (address, string) for TAO005 argument checks
  const addressTypedVars = new Set<string>(["msg.sender", "tx.origin"]);
  const stringTypedVars = new Set<string>();
  for (const m of clean.matchAll(/\baddress(?:\s+payable)?\s+(?:(?:public|private|internal|constant|immutable|memory|calldata)\s+)*([A-Za-z_][A-Za-z0-9_]*)\b/g)) {
    addressTypedVars.add(m[1]);
  }
  for (const m of clean.matchAll(/\bstring\s+(?:(?:memory|calldata|storage|public|private|internal)\s+)*([A-Za-z_][A-Za-z0-9_]*)\b/g)) {
    stringTypedVars.add(m[1]);
  }

  // Track variables holding unscaled msg.value or 1e18/ether values
  const weiScaledVars = new Set<string>(["msg.value"]);
  for (const m of clean.matchAll(/\buint(?:256|128|64)?\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/g)) {
    const vName = m[1];
    const expr = m[2];
    const hasDiv1e9 = /\/\s*(?:1e9|10\s*\*\*\s*9|1_000_000_000|1000000000|WEI_PER_RAO|RAO_SCALE|RAO_DIVISOR)\b/i.test(expr);
    if (!hasDiv1e9 && (/\bmsg\.value\b/.test(expr) || /\b(?:1e18|10\s*\*\*\s*18|1 ether|\bether\b)/.test(expr))) {
      weiScaledVars.add(vName);
    }
  }

  // 2. Scan all literal addresses in the Subtensor 0x080x range (TAO007, TAO002, TAO003)
  let stakingV1Offset: number | null = null;
  let stakingV2Offset: number | null = null;

  const addrLiteralRegex = /\b0x[0-9a-fA-F]{4,40}\b/g;
  for (const m of clean.matchAll(addrLiteralRegex)) {
    const rawLit = m[0];
    const offset = m.index ?? 0;
    // Only treat 40-char hex literals or address(0x08xx) casts as addresses (skip random 4-byte selectors like 0x08c379a0)
    const before = clean.slice(Math.max(0, offset - 20), offset);
    const isFullAddr = rawLit.length === 42;
    const isShortAddrCast = rawLit.length <= 6 && /address\s*\(\s*$/.test(before);
    if (!isFullAddr && !isShortAddrCast) continue;

    const normalized = normalizeHexAddress(rawLit);
    if (!normalized) continue;

    if (isSubtensorAddressRange(normalized)) {
      const entry = getPrecompileByAddress(normalized);
      if (!entry) {
        addDiagnostic(
          "TAO007",
          offset,
          rawLit.length,
          `Address ${normalized} is in the Subtensor 0x080x precompile range but is not registered in opentensor/subtensor (valid range: 0x0800..0x0814).`
        );
      } else {
        precompilesReferenced.add(`${entry.interfaceName} (${entry.shortAddress})`);
        if (normalized === STAKING_V1_ADDR && stakingV1Offset === null) stakingV1Offset = offset;
        if (normalized === STAKING_V2_ADDR && stakingV2Offset === null) stakingV2Offset = offset;
      }
    }
  }

  // TAO002: Mixing Staking V1 (0x0801) and Staking V2 (0x0805)
  if (stakingV1Offset !== null && stakingV2Offset !== null) {
    addDiagnostic(
      "TAO002",
      stakingV1Offset,
      42,
      "Contract references both IStaking V1 (0x0801, payable wei) and IStakingV2 (0x0805, non-payable rao). Mixing both causes unit and accounting errors."
    );
  } else if (stakingV1Offset !== null) {
    // TAO003: Deprecated V1 usage
    addDiagnostic(
      "TAO003",
      stakingV1Offset,
      42,
      "Contract uses legacy IStaking V1 (0x0801), which lacks dTAO slippage-protected staking (addStakeLimit / removeStakeLimit)."
    );
  }

  // Helper to resolve a receiver expression (e.g. `STAKING`, `IStakingV2(0x0805)`, `address(0x0805)`) to a PrecompileEntry
  function resolveTargetPrecompile(targetExpr: string): PrecompileEntry | undefined {
    const trimmed = targetExpr.trim();
    const direct = parseAddressLiteral(trimmed);
    if (direct) return getPrecompileByAddress(direct);

    if (varToAddress.has(trimmed)) {
      return getPrecompileByAddress(varToAddress.get(trimmed)!);
    }

    const castMatch = trimmed.match(/^[A-Za-z_][A-Za-z0-9_]*\s*\(\s*([^)]+)\s*\)$/);
    if (castMatch) {
      const inner = castMatch[1].trim();
      const addr = parseAddressLiteral(inner) ?? varToAddress.get(inner);
      if (addr) return getPrecompileByAddress(addr);
    }
    return undefined;
  }

  // 3. Check low-level calls: .delegatecall, .callcode, .call, .staticcall (TAO004, TAO008, TAO009, TAO010)
  const lowLevelRegex =
    /([A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)\s*\.\s*(delegatecall|callcode|call|staticcall)\s*(\{[^}]*\})?\s*\(/g;

  for (const m of clean.matchAll(lowLevelRegex)) {
    const receiver = m[1];
    const callKind = m[2];
    const callOptions = m[3] ?? "";
    const offset = m.index ?? 0;
    const openParenIdx = offset + m[0].length - 1;
    const precompile = resolveTargetPrecompile(receiver);
    if (!precompile) continue;

    precompilesReferenced.add(`${precompile.interfaceName} (${precompile.shortAddress})`);
    const callArgs = extractBalancedParens(clean, openParenIdx);
    const callArgText = callArgs ? callArgs.content : "";

    // TAO004: delegatecall / callcode to foreign-frame-restricted precompile
    if ((callKind === "delegatecall" || callKind === "callcode") && !precompile.acceptsForeignFrame) {
      addDiagnostic(
        "TAO004",
        offset,
        m[0].length,
        `${callKind.toUpperCase()} to ${precompile.interfaceName} (${precompile.shortAddress}) always reverts on Subtensor: accepts_foreign_frame() is false for signed-dispatch precompiles.`,
        `Replace .${callKind}(...) with a standard typed call (${precompile.interfaceName}(${precompile.shortAddress}).method(...)) or .call(...).`
      );
    }

    // TAO009: Unchecked low-level call return value (supports multiline and pre-declared `(ok, ) =`)
    const lookbehind = clean.slice(Math.max(0, offset - 140), offset);
    const assignedBool = /\(\s*(?:bool\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*,[^)]*\)\s*=\s*$/.exec(lookbehind);
    if (!assignedBool) {
      addDiagnostic(
        "TAO009",
        offset,
        m[0].length,
        `Low-level .${callKind}() to ${precompile.interfaceName} (${precompile.shortAddress}) ignores its boolean success return value.`
      );
    } else {
      const okVar = assignedBool[1];
      const lookahead = clean.slice(callArgs ? callArgs.endIdx : offset, (callArgs ? callArgs.endIdx : offset) + 320);
      const checkedRegex = new RegExp(
        `(?:require\\s*\\(\\s*${okVar}\\b|if\\s*\\(\\s*!\\s*${okVar}\\b|assert\\s*\\(\\s*${okVar}\\b)`
      );
      if (!checkedRegex.test(lookahead)) {
        addDiagnostic(
          "TAO009",
          offset,
          m[0].length,
          `Return flag \`${okVar}\` from ${precompile.interfaceName}.${callKind}() is captured but never checked with require() or revert.`
        );
      }
    }

    // TAO008: Verify selector in abi.encodeWithSignature / abi.encodeWithSelector
    const sigMatch = callArgText.match(/abi\.encodeWithSignature\s*\(\s*["']([^"']+)["']/);
    if (sigMatch && precompile.functions.length > 0) {
      const sig = sigMatch[1].replace(/\s+/g, "");
      const selector = computeFunctionSelector(sig);
      const found = findFunctionBySelector(precompile, selector);
      if (!found) {
        addDiagnostic(
          "TAO008",
          offset,
          m[0].length,
          `Signature "${sig}" (selector ${selector}) does not match any function on ${precompile.interfaceName} (${precompile.shortAddress}).`
        );
      } else if (callOptions && /value\s*:/.test(callOptions) && found.stateMutability !== "payable") {
        addDiagnostic(
          "TAO010",
          offset,
          m[0].length,
          `Sending ETH/TAO via ${callOptions} to non-payable ${precompile.interfaceName}.${found.name} (${found.stateMutability}) will revert.`
        );
      }
    }

    const selMatch = callArgText.match(/abi\.encodeWithSelector\s*\(\s*(0x[0-9a-fA-F]{8})\b/);
    if (selMatch && precompile.functions.length > 0) {
      const sel = selMatch[1].toLowerCase();
      if (!findFunctionBySelector(precompile, sel)) {
        addDiagnostic(
          "TAO008",
          offset,
          m[0].length,
          `Selector ${sel} does not exist on ${precompile.interfaceName} (${precompile.shortAddress}).`
        );
      }
    }
  }

  // 4. Check typed interface calls: IStakingV2(0x0805).addStake{...}(...) or STAKING.addStake(...)
  const typedCallRegex =
    /([A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*(\{[^}]*\})?\s*\(/g;

  for (const m of clean.matchAll(typedCallRegex)) {
    const receiver = m[1];
    const methodName = m[2];
    const callOptions = m[3] ?? "";
    const offset = m.index ?? 0;

    if (["call", "staticcall", "delegatecall", "callcode"].includes(methodName)) continue;

    const precompile = resolveTargetPrecompile(receiver);
    if (!precompile) continue;

    // Built-in EVM address payable .transfer()/.send() is not an ABI call on non-BalanceTransfer precompiles
    if ((methodName === "transfer" || methodName === "send") && precompile.shortAddress !== "0x0800") {
      continue;
    }

    precompilesReferenced.add(`${precompile.interfaceName} (${precompile.shortAddress})`);
    const openParenIdx = offset + m[0].length - 1;
    const argsParsed = extractBalancedParens(clean, openParenIdx);
    const argsList = argsParsed ? splitTopLevelArgs(argsParsed.content) : [];

    // TAO008: Method exists on precompile ABI?
    const matchingFuncs = findFunctionsByName(precompile, methodName);
    if (precompile.functions.length > 0 && matchingFuncs.length === 0) {
      addDiagnostic(
        "TAO008",
        offset,
        m[0].length,
        `Method \`${methodName}\` does not exist on ${precompile.interfaceName} (${precompile.shortAddress}).`
      );
      continue;
    }

    // TAO010: {value: ...} sent to non-payable precompile function
    if (callOptions && /value\s*:/.test(callOptions)) {
      const anyPayable = matchingFuncs.some((f) => f.stateMutability === "payable");
      if (matchingFuncs.length > 0 && !anyPayable) {
        addDiagnostic(
          "TAO010",
          offset,
          m[0].length,
          `Sending value (${callOptions}) to non-payable ${precompile.interfaceName}.${methodName}() at ${precompile.shortAddress} will revert.`
        );
      }
    }

    // TAO011: Deprecated IMetagraph.getRank / getTrust
    if (precompile.shortAddress === "0x0802" && (methodName === "getRank" || methodName === "getTrust")) {
      addDiagnostic(
        "TAO011",
        offset,
        m[0].length,
        `IMetagraph.${methodName}() is deprecated in opentensor/subtensor and always returns 0.`
      );
    }

    // TAO001: Wei-to-Rao mismatch on rao-denominated precompile calls
    const isV1PayableAddStake = precompile.shortAddress === "0x0801" && methodName === "addStake";
    if (!isV1PayableAddStake && RAO_FUNCTIONS.has(methodName)) {
      for (const arg of argsList) {
        const hasRaoDiv = /\/\s*(?:1e9|10\s*\*\*\s*9|1_000_000_000|1000000000|WEI_PER_RAO|RAO_SCALE|RAO_DIVISOR)\b/i.test(arg);
        if (hasRaoDiv) continue;

        const usesWei =
          /\bmsg\.value\b/.test(arg) ||
          /\b(?:1e18|10\s*\*\*\s*18|\bether\b)/.test(arg) ||
          Array.from(weiScaledVars).some((v) => v !== "msg.value" && new RegExp(`\\b${v}\\b`).test(arg));

        if (usesWei) {
          addDiagnostic(
            "TAO001",
            offset,
            m[0].length,
            `18-decimal wei expression \`${arg}\` passed to rao-denominated ${precompile.interfaceName}.${methodName}(). This overstates the amount by 10^9x (1 TAO = 1e9 rao, not 1e18).`
          );
          break;
        }
      }
    }

    // TAO012: Unbounded slippage on IStakingV2 (0x0805)
    if (precompile.shortAddress === "0x0805" && SLIPPAGE_UNBOUNDED_FUNCTIONS.has(methodName)) {
      // Root subnet (netuid 0) has a 1:1 TAO rate; non-root subnets use dTAO AMM pools
      let isRootOnly = false;
      if (methodName === "moveStake") {
        isRootOnly = argsList[2] === "0" && argsList[3] === "0";
      } else if (methodName !== "swapStake") {
        const lastArg = argsList[argsList.length - 1] ?? "";
        isRootOnly = lastArg === "0";
      }
      if (!isRootOnly) {
        addDiagnostic(
          "TAO012",
          offset,
          m[0].length,
          `${precompile.interfaceName}.${methodName}() has no slippage limit for dTAO subnet pools. Use ${methodName}Limit() with a minimum/maximum price bound.`
        );
      }
    }

    // TAO005: H160 address or SS58 string passed where bytes32 Substrate pubkey is required
    if (PUBKEY_PARAM_FUNCTIONS.has(methodName) && matchingFuncs.length > 0) {
      const refFunc = matchingFuncs[0];
      for (let i = 0; i < Math.min(argsList.length, refFunc.inputs.length); i++) {
        if (refFunc.inputs[i].type !== "bytes32") continue;
        const arg = argsList[i];
        const isStringLiteral = /^["']5[1-9A-HJ-NP-Za-km-z]{46,48}["']$/.test(arg) || /^["']/.test(arg);
        const isRawH160Literal = /^0x[0-9a-fA-F]{40}$/.test(arg);
        const isAddressCast = /^address\s*\(/.test(arg);
        const isAddressVar = addressTypedVars.has(arg);
        const isStringVar = stringTypedVars.has(arg);

        if (isStringLiteral || isRawH160Literal || isAddressCast || isAddressVar || isStringVar) {
          addDiagnostic(
            "TAO005",
            offset,
            m[0].length,
            `Argument \`${arg}\` passed to ${precompile.interfaceName}.${methodName}() parameter #${i + 1} (${refFunc.inputs[i].name || "pubkey"}) expects a 32-byte Substrate AccountId (bytes32), not an H160 address or SS58 string.`
          );
        }
      }
    }
  }

  // 5. TAO006: Unnormalized u16 (0..65535) metagraph score usage
  const metagraphScoreVars = new Map<string, number>();
  const scoreAssignRegex =
    /\b(?:uint(?:16|32|64|256)?\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[^;]*\.\s*(getVtrust|getConsensus|getIncentive|getDividends|getEmission|getTrust|getRank)\s*\(/g;
  for (const m of clean.matchAll(scoreAssignRegex)) {
    metagraphScoreVars.set(m[1], m.index ?? 0);
  }

  for (const [varName, declOffset] of metagraphScoreVars.entries()) {
    // Check if this specific variable is divided by 65535 / type(uint16).max / U16_MAX nearby
    const afterDecl = clean.slice(declOffset, declOffset + 700);
    const isNormalized = new RegExp(
      `\\b${varName}\\b[^;\\n]*\\/\\s*(?:65535|65_535|type\\s*\\(\\s*uint16\\s*\\)\\s*\\.\\s*max|U16_MAX|MAX_U16)`
    ).test(afterDecl);
    if (isNormalized) continue;

    // Look for direct comparison against small percentage-like threshold (<= 100) or direct arithmetic
    const directCmp = new RegExp(`\\b${varName}\\s*(?:>=|<=|>|<|==)\\s*(\\d+)\\b`).exec(afterDecl);
    if (directCmp) {
      const num = parseInt(directCmp[1], 10);
      if (num > 0 && num <= 100) {
        addDiagnostic(
          "TAO006",
          declOffset + directCmp.index,
          directCmp[0].length,
          `Metagraph u16 score \`${varName}\` (0..65535 scale) is compared directly against ${num} without dividing by 65535 (type(uint16).max).`
        );
      }
    }
  }

  // 6. TAO013: Wei-to-Rao dust truncation (`msg.value / 1e9` without `% 1e9` check)
  const div1e9Regex = /\bmsg\.value\s*\/\s*(?:1e9|10\s*\*\*\s*9|1_000_000_000|1000000000|WEI_PER_RAO)\b/g;
  for (const m of clean.matchAll(div1e9Regex)) {
    const offset = m.index ?? 0;
    const windowStart = Math.max(0, offset - 350);
    const windowEnd = Math.min(clean.length, offset + 350);
    const context = clean.slice(windowStart, windowEnd);
    const checksRemainder = /\bmsg\.value\s*%\s*(?:1e9|10\s*\*\*\s*9|1_000_000_000|1000000000|WEI_PER_RAO)\b/.test(context);
    if (!checksRemainder) {
      addDiagnostic(
        "TAO013",
        offset,
        m[0].length,
        "`msg.value / 1e9` truncates sub-rao dust (< 1e9 wei) because `msg.value % 1e9` is neither checked nor refunded."
      );
    }
  }

  // 7. TAO014: Zero-padding EVM H160 to bytes32 instead of HashedAddressMapping
  const zeroPadRegex = /bytes32\s*\(\s*(?:uint256\s*\(\s*uint160\s*\([^)]+\)\s*\)|bytes20\s*\([^)]+\))\s*\)/g;
  for (const m of clean.matchAll(zeroPadRegex)) {
    addDiagnostic(
      "TAO014",
      m.index ?? 0,
      m[0].length,
      `Zero-padding an EVM address via \`${m[0]}\` does not match Subtensor's Frontier HashedAddressMapping (blake2b_256("evm:" || h160)).`
    );
  }

  diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const d of diagnostics) {
    if (d.severity === "error") errorCount++;
    else if (d.severity === "warning") warningCount++;
    else infoCount++;
  }

  return {
    file,
    durationMs: Number((performance.now() - startTime).toFixed(2)),
    diagnostics,
    errorCount,
    warningCount,
    infoCount,
    precompilesReferenced: Array.from(precompilesReferenced).sort(),
  };
}
