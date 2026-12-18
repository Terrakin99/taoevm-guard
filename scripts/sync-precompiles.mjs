#!/usr/bin/env node
/**
 * Reproducible sync script for Bittensor Subtensor EVM precompiles.
 * Fetches opentensor/subtensor precompiles/src/lib.rs, module .rs files, and solidity/*.abi
 * at a pinned commit SHA and generates packages/core/src/generated/precompiles.json.
 * Zero hardcoded addresses, selectors, or foreign-frame flags.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT, "packages", "core", "src", "generated", "precompiles.json");

const DEFAULT_REPO = "opentensor/subtensor";
const DEFAULT_COMMIT = "2ef149c0960e9e5495af2833b35574cb4e69ee8a";

function parseArgs(argv) {
  const opts = { repo: DEFAULT_REPO, ref: DEFAULT_COMMIT };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--ref" && argv[i + 1]) opts.ref = argv[++i];
    if (argv[i] === "--repo" && argv[i + 1]) opts.repo = argv[++i];
  }
  return opts;
}

// Pure-JS Keccak-256 (Ethereum / Solidity selector standard, NOT NIST SHA3-256)
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const RHO = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];
const MASK64 = (1n << 64n) - 1n;
function rotl64(x, n) {
  const s = BigInt(n);
  return ((x << s) | (x >> (64n - s))) & MASK64;
}

function keccak256Hex(inputStr) {
  const data = new TextEncoder().encode(inputStr);
  const rate = 136; // 1088 bits
  const paddedLen = Math.ceil((data.length + 1) / rate) * rate;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x01; // Keccak padding (0x01, not SHA3's 0x06)
  padded[paddedLen - 1] |= 0x80;

  const state = new Array(25).fill(0n);
  const view = new DataView(padded.buffer);

  for (let offset = 0; offset < paddedLen; offset += rate) {
    for (let i = 0; i < rate / 8; i++) {
      state[i] ^= view.getBigUint64(offset + i * 8, true);
    }
    for (let round = 0; round < 24; round++) {
      // Theta
      const c = new Array(5).fill(0n);
      for (let x = 0; x < 5; x++) {
        c[x] = state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20];
      }
      const d = new Array(5).fill(0n);
      for (let x = 0; x < 5; x++) {
        d[x] = c[(x + 4) % 5] ^ rotl64(c[(x + 1) % 5], 1);
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          state[x + 5 * y] ^= d[x];
        }
      }
      // Rho & Pi
      const b = new Array(25).fill(0n);
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          const newX = y;
          const newY = (2 * x + 3 * y) % 5;
          b[newX + 5 * newY] = rotl64(state[x + 5 * y], RHO[x][y]);
        }
      }
      // Chi
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          state[x + 5 * y] = b[x + 5 * y] ^ ((~b[((x + 1) % 5) + 5 * y] & MASK64) & b[((x + 2) % 5) + 5 * y]);
        }
      }
      // Iota
      state[0] ^= RC[round];
    }
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) {
    outView.setBigUint64(i * 8, state[i], true);
  }
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

function canonicalParamType(param) {
  if (param.type.startsWith("tuple")) {
    const suffix = param.type.slice("tuple".length);
    const inner = (param.components || []).map(canonicalParamType).join(",");
    return `(${inner})${suffix}`;
  }
  return param.type;
}

function computeSelector(abiItem) {
  const sig = `${abiItem.name}(${(abiItem.inputs || []).map(canonicalParamType).join(",")})`;
  return {
    signature: sig,
    selector: "0x" + keccak256Hex(sig).slice(0, 8),
  };
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": "TaoEVM-Guard-Sync/1.0" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

function toFullAddress(indexNum) {
  return "0x" + indexNum.toString(16).padStart(40, "0");
}

function toShortAddress(indexNum) {
  return "0x" + indexNum.toString(16).padStart(4, "0");
}

// Map Rust struct names to solidity/*.abi basenames (verified against precompiles/src/solidity/)
const ABI_BASENAME_BY_STRUCT = {
  Ed25519Verify: "ed25519Verify",
  Sr25519Verify: "sr25519Verify",
  BalanceTransferPrecompile: "balanceTransfer",
  StakingPrecompile: "staking",
  StakingPrecompileV2: "stakingV2",
  SubnetPrecompile: "subnet",
  MetagraphPrecompile: "metagraph",
  NeuronPrecompile: "neuron",
  StorageQueryPrecompile: null, // raw SCALE storage query precompile has no Solidity ABI file
  UidLookupPrecompile: "uidLookup",
  AlphaPrecompile: "alpha",
  CrowdloanPrecompile: "crowdloan",
  LeasingPrecompile: "leasing",
  VotingPowerPrecompile: "votingPower",
  ProxyPrecompile: "proxy",
  AddressMappingPrecompile: "addressMapping",
  BalancePrecompile: "balance",
  SchedulerPrecompile: "scheduler",
  DrandPrecompile: "drand",
  TimestampPrecompile: "timestamp",
  RuntimeConfigurationPrecompile: "runtimeConfiguration",
  PrecompileRegistry: "registry",
  GammaPrecompile: "gamma",
};

function parseLibRs(libRs) {
  // 1. Parse `pub use <mod>::<Struct>;` and `pub use <mod>::{A, B};`
  const structToMod = new Map();
  for (const m of libRs.matchAll(/pub\s+use\s+([a-z0-9_]+)::\{([^}]+)\};/g)) {
    const modName = m[1];
    for (const part of m[2].split(",")) {
      const s = part.trim();
      if (s) structToMod.set(s, modName);
    }
  }
  for (const m of libRs.matchAll(/pub\s+use\s+([a-z0-9_]+)::([A-Za-z0-9_]+);/g)) {
    structToMod.set(m[2], m[1]);
  }

  // 2. Parse accepts_foreign_frame(address: H160) -> bool
  const foreignMatch = libRs.match(/fn\s+accepts_foreign_frame\([\s\S]*?\{([\s\S]*?)\n    \}/);
  if (!foreignMatch) throw new Error("Could not find accepts_foreign_frame in lib.rs");
  const foreignFrameStructs = new Set();
  for (const m of foreignMatch[1].matchAll(/hash\(([A-Za-z0-9_]+)::<[^>]+>::INDEX\)/g)) {
    foreignFrameStructs.add(m[1]);
  }

  // 3. Parse used_addresses()
  const usedMatch = libRs.match(/pub\s+fn\s+used_addresses\(\)\s*->\s*\[[^\]]+\]\s*\{\s*\[([\s\S]*?)\]/);
  if (!usedMatch) throw new Error("Could not find used_addresses in lib.rs");
  const registeredStructs = [];
  for (const m of usedMatch[1].matchAll(/hash\(([A-Za-z0-9_]+)::<[^>]+>::INDEX\)/g)) {
    registeredStructs.push(m[1]);
  }

  return { structToMod, foreignFrameStructs, registeredStructs };
}

function parseIndexForStruct(rustSource, structName) {
  // Match `impl<...> PrecompileExt<...> for <StructName><...> ... { const INDEX: u64 = <num>; }`
  // Also handle hex or decimal literals and underscore separators.
  const regex = new RegExp(
    `for\\s+${structName}\\b[\\s\\S]*?const\\s+INDEX\\s*:\\s*u64\\s*=\\s*(0x[0-9a-fA-F_]+|[0-9_]+)\\s*;`,
    "m"
  );
  const m = rustSource.match(regex);
  if (!m) {
    throw new Error(`Could not find const INDEX: u64 for ${structName}`);
  }
  const raw = m[1].replace(/_/g, "");
  return raw.startsWith("0x") ? parseInt(raw, 16) : parseInt(raw, 10);
}

function parseInterfaceName(solSource, fallback) {
  const m = solSource.match(/interface\s+([A-Za-z0-9_]+)/);
  return m ? m[1] : fallback;
}

async function main() {
  const { repo, ref } = parseArgs(process.argv.slice(2));
  const rawBase = `https://raw.githubusercontent.com/${repo}/${ref}/precompiles/src`;

  console.log(`Syncing precompiles from ${repo}@${ref}...`);
  const libRs = await fetchText(`${rawBase}/lib.rs`);
  const { structToMod, foreignFrameStructs, registeredStructs } = parseLibRs(libRs);

  if (registeredStructs.length === 0) {
    throw new Error("Parsed 0 registered structs from lib.rs");
  }

  // Cache module Rust files so staking.rs is only fetched once
  const modCache = new Map();
  async function getModRs(modName) {
    if (!modCache.has(modName)) {
      modCache.set(modName, await fetchText(`${rawBase}/${modName}.rs`));
    }
    return modCache.get(modName);
  }

  const precompiles = [];
  for (const structName of registeredStructs) {
    const modName = structToMod.get(structName);
    if (!modName) {
      throw new Error(`No pub use module mapping found for ${structName}`);
    }
    const modRs = await getModRs(modName);
    const index = parseIndexForStruct(modRs, structName);
    const acceptsForeignFrame = foreignFrameStructs.has(structName);
    const abiBase = ABI_BASENAME_BY_STRUCT[structName];

    let functions = [];
    let interfaceName = `I${structName.replace(/Precompile$/, "")}`;
    let abiFile = null;
    let solFile = null;

    if (abiBase) {
      abiFile = `precompiles/src/solidity/${abiBase}.abi`;
      solFile = `precompiles/src/solidity/${abiBase}.sol`;
      const [abiText, solText] = await Promise.all([
        fetchText(`${rawBase}/solidity/${abiBase}.abi`),
        fetchText(`${rawBase}/solidity/${abiBase}.sol`),
      ]);
      const abiJson = JSON.parse(abiText);
      interfaceName = structName === "StakingPrecompileV2" ? "IStakingV2" : parseInterfaceName(solText, interfaceName);
      functions = abiJson
        .filter((item) => item.type === "function")
        .map((item) => {
          const { signature, selector } = computeSelector(item);
          return {
            name: item.name,
            signature,
            selector,
            stateMutability: item.stateMutability || "nonpayable",
            inputs: (item.inputs || []).map((p) => ({
              name: p.name || "",
              type: p.type,
              ...(p.components ? { components: p.components } : {}),
            })),
            outputs: (item.outputs || []).map((p) => ({
              name: p.name || "",
              type: p.type,
              ...(p.components ? { components: p.components } : {}),
            })),
          };
        });
    }

    const isSubtensorRange = index >= 0x0800 && index <= 0x08ff;
    precompiles.push({
      structName,
      moduleName: modName,
      interfaceName,
      category: isSubtensorRange ? "subtensor" : "substrate-crypto",
      index,
      shortAddress: toShortAddress(index),
      address: toFullAddress(index),
      acceptsForeignFrame,
      abiFile,
      solFile,
      functionCount: functions.length,
      functions,
    });
  }

  precompiles.sort((a, b) => a.index - b.index);

  const subtensorCount = precompiles.filter((p) => p.category === "subtensor").length;
  const totalFunctions = precompiles.reduce((acc, p) => acc + p.functionCount, 0);

  const payload = {
    schemaVersion: 1,
    sourceRepo: repo,
    commit: ref,
    syncedFrom: `https://github.com/${repo}/tree/${ref}/precompiles/src`,
    totalPrecompiles: precompiles.length,
    subtensorPrecompiles: subtensorCount,
    totalFunctions,
    precompiles,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");

  console.log(
    `Wrote ${OUTPUT_PATH} (${precompiles.length} precompiles: ${subtensorCount} Subtensor 0x080x + ${
      precompiles.length - subtensorCount
    } Substrate crypto, ${totalFunctions} ABI functions).`
  );
  for (const p of precompiles) {
    console.log(
      `  ${p.shortAddress} (${p.index}) ${p.interfaceName.padEnd(24)} foreignFrame=${String(
        p.acceptsForeignFrame
      ).padEnd(5)} funcs=${p.functionCount}`
    );
  }
}

main().catch((err) => {
  console.error("sync-precompiles failed:", err);
  process.exit(1);
});
