import type { AbiParam, PrecompileFunction } from "@taoevm-guard/core";

/**
 * Minimal ABI encoder/decoder for Subtensor read-only precompile calls.
 * Supports uint8..uint256, int*, bool, address, bytes32, and simple tuple/array outputs.
 */

export function isSimpleSupportedInput(type: string): boolean {
  return (
    /^u?int(8|16|32|64|128|256)?$/.test(type) ||
    type === "bool" ||
    type === "address" ||
    type === "bytes32"
  );
}

function encodeWord(type: string, rawValue: string): string {
  const val = rawValue.trim();

  if (type === "bool") {
    const isTrue = val === "true" || val === "1";
    return (isTrue ? "1" : "0").padStart(64, "0");
  }

  if (type === "address") {
    const hex = val.replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(hex)) {
      throw new Error(`Invalid address: ${val}`);
    }
    return hex.padStart(64, "0");
  }

  if (type === "bytes32") {
    const hex = val.replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hex)) {
      throw new Error(`Expected 32-byte hex (64 hex chars) for bytes32, got: ${val}`);
    }
    return hex;
  }

  if (/^uint(8|16|32|64|128|256)?$/.test(type)) {
    if (!/^\d+$/.test(val)) {
      throw new Error(`Expected non-negative integer for ${type}, got: ${val}`);
    }
    const n = BigInt(val);
    return n.toString(16).padStart(64, "0");
  }

  if (/^int(8|16|32|64|128|256)?$/.test(type)) {
    const n = BigInt(val);
    const two256 = 1n << 256n;
    const encoded = n < 0n ? two256 + n : n;
    return encoded.toString(16).padStart(64, "0");
  }

  throw new Error(`Unsupported input type for quick runner: ${type}`);
}

export function encodeFunctionCall(fn: PrecompileFunction, rawArgs: string[]): string {
  if (rawArgs.length !== fn.inputs.length) {
    throw new Error(`Expected ${fn.inputs.length} argument(s), got ${rawArgs.length}`);
  }
  const encodedWords = fn.inputs.map((param, idx) => encodeWord(param.type, rawArgs[idx] ?? ""));
  return fn.selector + encodedWords.join("");
}

export interface DecodedOutputItem {
  name: string;
  type: string;
  value: string;
}

export function decodeFunctionResult(outputs: AbiParam[], rawHex: string): DecodedOutputItem[] {
  const clean = rawHex.replace(/^0x/i, "");
  if (!clean) {
    return [{ name: "result", type: "bytes", value: "(empty return data)" }];
  }

  // Decode static single or multi-word outputs cleanly
  const items: DecodedOutputItem[] = [];
  let wordIdx = 0;

  for (const out of outputs) {
    const word = clean.slice(wordIdx * 64, (wordIdx + 1) * 64);
    wordIdx++;
    if (!word) {
      items.push({ name: out.name || `out${wordIdx - 1}`, type: out.type, value: "0x" + clean });
      continue;
    }

    if (/^uint(8|16|32|64|128|256)?$/.test(out.type)) {
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: BigInt("0x" + word).toString(10),
      });
    } else if (/^int(8|16|32|64|128|256)?$/.test(out.type)) {
      const raw = BigInt("0x" + word);
      const signed = raw >= 1n << 255n ? raw - (1n << 256n) : raw;
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: signed.toString(10),
      });
    } else if (out.type === "bool") {
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: BigInt("0x" + word) !== 0n ? "true" : "false",
      });
    } else if (out.type === "address") {
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: "0x" + word.slice(24),
      });
    } else if (out.type === "bytes32") {
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: "0x" + word,
      });
    } else {
      // Dynamic / tuple outputs: present raw hex safely
      items.push({
        name: out.name || `out${wordIdx - 1}`,
        type: out.type,
        value: "0x" + clean,
      });
      break;
    }
  }

  if (items.length === 0) {
    items.push({ name: "raw", type: "bytes", value: "0x" + clean });
  }
  return items;
}
