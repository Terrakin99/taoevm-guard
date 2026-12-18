import rawRegistry from "./generated/precompiles.json" with { type: "json" };
import type { PrecompileEntry, PrecompileFunction, PrecompileRegistryData } from "./types.js";

export const PRECOMPILE_REGISTRY: PrecompileRegistryData = rawRegistry as PrecompileRegistryData;

const byAddress = new Map<string, PrecompileEntry>();
const byShortAddress = new Map<string, PrecompileEntry>();
const byIndex = new Map<number, PrecompileEntry>();
const byInterface = new Map<string, PrecompileEntry[]>();

for (const entry of PRECOMPILE_REGISTRY.precompiles) {
  byAddress.set(entry.address.toLowerCase(), entry);
  byShortAddress.set(entry.shortAddress.toLowerCase(), entry);
  byIndex.set(entry.index, entry);

  const key = entry.interfaceName.toLowerCase();
  const list = byInterface.get(key) ?? [];
  list.push(entry);
  byInterface.set(key, list);
}

export function normalizeHexAddress(addr: string): string | null {
  const cleaned = addr.trim().toLowerCase();
  if (!/^0x[0-9a-f]+$/.test(cleaned)) return null;
  const hex = cleaned.slice(2);
  if (hex.length > 40) return null;
  return "0x" + hex.padStart(40, "0");
}

export function getPrecompileByAddress(addr: string): PrecompileEntry | undefined {
  const normalized = normalizeHexAddress(addr);
  if (!normalized) return undefined;
  return byAddress.get(normalized);
}

export function getPrecompileByIndex(index: number): PrecompileEntry | undefined {
  return byIndex.get(index);
}

export function getPrecompilesByInterface(interfaceName: string): PrecompileEntry[] {
  return byInterface.get(interfaceName.toLowerCase()) ?? [];
}

export function getSubtensorPrecompiles(): PrecompileEntry[] {
  return PRECOMPILE_REGISTRY.precompiles.filter((p) => p.category === "subtensor");
}

export function findFunctionBySelector(
  precompile: PrecompileEntry,
  selector: string
): PrecompileFunction | undefined {
  const norm = selector.toLowerCase();
  return precompile.functions.find((f) => f.selector.toLowerCase() === norm);
}

export function findFunctionsByName(
  precompile: PrecompileEntry,
  name: string
): PrecompileFunction[] {
  return precompile.functions.filter((f) => f.name === name);
}

export function isSubtensorAddressRange(addr: string): boolean {
  const normalized = normalizeHexAddress(addr);
  if (!normalized) return false;
  // 0x0000...0800 through 0x0000...08ff (40 chars prefix + 2 hex digits)
  const prefix = normalized.slice(0, 40);
  return prefix === "0x00000000000000000000000000000000000008";
}

export function getAllKnownAddresses(): Set<string> {
  return new Set(byAddress.keys());
}
