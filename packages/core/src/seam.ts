import { blake2b } from "@noble/hashes/blake2b";
import { keccak_256 } from "@noble/hashes/sha3";

// Constants for Bittensor / Subtensor EVM units
export const RAO_PER_TAO = 1_000_000_000n; // 10^9
export const WEI_PER_RAO = 1_000_000_000n; // 10^9
export const WEI_PER_TAO = 1_000_000_000_000_000_000n; // 10^18
export const U16_MAX = 65535;
export const DEFAULT_SS58_PREFIX = 42; // Bittensor / generic Substrate SS58 prefix

// Base58 alphabet (Bitcoin / Substrate SS58)
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map<string, number>(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx])
);
const SS58_PREFIX_BYTES = new TextEncoder().encode("SS58PRE");
const EVM_MAPPING_PREFIX = new TextEncoder().encode("evm:");

export function bytesToHex(bytes: Uint8Array, prefix = true): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return prefix ? "0x" + hex : hex;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error(`Invalid hex string: ${hex}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let num = 0n;
  for (const b of bytes) {
    num = (num << 8n) | BigInt(b);
  }
  let encoded = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    encoded = BASE58_ALPHABET[rem] + encoded;
  }
  for (const b of bytes) {
    if (b === 0) encoded = "1" + encoded;
    else break;
  }
  return encoded;
}

export function base58Decode(str: string): Uint8Array {
  if (!str) throw new Error("Empty Base58 string");
  let num = 0n;
  for (const ch of str) {
    const val = BASE58_MAP.get(ch);
    if (val === undefined) throw new Error(`Invalid Base58 character: ${ch}`);
    num = num * 58n + BigInt(val);
  }
  const bytes: number[] = [];
  while (num > 0n) {
    bytes.push(Number(num & 0xffn));
    num >>= 8n;
  }
  bytes.reverse();
  let leadingZeros = 0;
  for (const ch of str) {
    if (ch === "1") leadingZeros++;
    else break;
  }
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

function ss58Checksum(payload: Uint8Array): Uint8Array {
  const input = new Uint8Array(SS58_PREFIX_BYTES.length + payload.length);
  input.set(SS58_PREFIX_BYTES, 0);
  input.set(payload, SS58_PREFIX_BYTES.length);
  const hash = blake2b(input, { dkLen: 64 });
  return hash.slice(0, 2);
}

/**
 * Encode a 32-byte Substrate public key (bytes32) into an SS58 address (default prefix 42 for Bittensor).
 */
export function pubkeyToSs58(pubkeyHex: string, prefix = DEFAULT_SS58_PREFIX): string {
  const pubkey = hexToBytes(pubkeyHex);
  if (pubkey.length !== 32) {
    throw new Error(`Expected 32-byte pubkey, got ${pubkey.length} bytes`);
  }
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 16383) {
    throw new Error(`Invalid SS58 prefix: ${prefix}`);
  }
  let prefixBytes: Uint8Array;
  if (prefix < 64) {
    prefixBytes = new Uint8Array([prefix]);
  } else {
    const first = ((prefix & 0x00fc) >> 2) | 0x40;
    const second = (prefix >> 8) | ((prefix & 0x0003) << 6);
    prefixBytes = new Uint8Array([first, second]);
  }

  const payload = new Uint8Array(prefixBytes.length + 32);
  payload.set(prefixBytes, 0);
  payload.set(pubkey, prefixBytes.length);
  const checksum = ss58Checksum(payload);

  const full = new Uint8Array(payload.length + 2);
  full.set(payload, 0);
  full.set(checksum, payload.length);
  return base58Encode(full);
}

/**
 * Decode an SS58 address into its prefix and 32-byte hex pubkey (bytes32), verifying the Blake2b-512 checksum.
 */
export function ss58ToPubkey(ss58: string): { prefix: number; pubkeyHex: string; pubkeyBytes: Uint8Array } {
  const decoded = base58Decode(ss58.trim());
  if (decoded.length < 35) {
    throw new Error("SS58 address is too short for a 32-byte AccountId");
  }
  let prefix: number;
  let offset: number;
  if ((decoded[0] & 0x40) === 0) {
    prefix = decoded[0];
    offset = 1;
  } else {
    const lower = ((decoded[0] & 0x3f) << 2) | (decoded[1] >> 6);
    const upper = decoded[1] & 0x3f;
    prefix = lower | (upper << 8);
    offset = 2;
  }
  if (decoded.length !== offset + 32 + 2) {
    throw new Error(`Unexpected SS58 decoded length: ${decoded.length}`);
  }
  const payload = decoded.slice(0, offset + 32);
  const checksum = decoded.slice(offset + 32);
  const expected = ss58Checksum(payload);
  if (checksum[0] !== expected[0] || checksum[1] !== expected[1]) {
    throw new Error("Invalid SS58 checksum");
  }
  const pubkeyBytes = decoded.slice(offset, offset + 32);
  return { prefix, pubkeyHex: bytesToHex(pubkeyBytes), pubkeyBytes };
}

/**
 * Frontier HashedAddressMapping<BlakeTwo256>:
 * Maps an EVM H160 address to its deterministic Substrate AccountId32 (bytes32):
 * blake2b_256(b"evm:" || h160_bytes)
 */
export function h160ToSubstrateAccount(
  h160Hex: string,
  ss58Prefix = DEFAULT_SS58_PREFIX
): { h160Checksum: string; pubkeyHex: string; ss58: string } {
  const addrBytes = hexToBytes(h160Hex.trim());
  if (addrBytes.length !== 20) {
    throw new Error(`Expected 20-byte H160 address, got ${addrBytes.length} bytes`);
  }
  const preimage = new Uint8Array(EVM_MAPPING_PREFIX.length + 20);
  preimage.set(EVM_MAPPING_PREFIX, 0);
  preimage.set(addrBytes, EVM_MAPPING_PREFIX.length);
  const pubkeyBytes = blake2b(preimage, { dkLen: 32 });
  const pubkeyHex = bytesToHex(pubkeyBytes);
  return {
    h160Checksum: toChecksumAddress(bytesToHex(addrBytes)),
    pubkeyHex,
    ss58: pubkeyToSs58(pubkeyHex, ss58Prefix),
  };
}

/**
 * EIP-55 checksummed H160 address.
 */
export function toChecksumAddress(h160Hex: string): string {
  const lower = h160Hex.replace(/^0x/i, "").toLowerCase();
  if (lower.length !== 40 || !/^[0-9a-f]{40}$/.test(lower)) {
    throw new Error(`Invalid H160 address: ${h160Hex}`);
  }
  const hashHex = bytesToHex(keccak_256(new TextEncoder().encode(lower)), false);
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    out += parseInt(hashHex[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  }
  return out;
}

/**
 * Derive a truncated H160 mirror (first 20 bytes of pubkey) — note: Subtensor uses
 * HashedAddressMapping for EVM->Substrate (one-way hash), while Substrate->EVM display
 * tools sometimes show the 20-byte mirror for reference.
 */
export function pubkeyToTruncatedH160(pubkeyHex: string): string {
  const bytes = hexToBytes(pubkeyHex);
  if (bytes.length !== 32) {
    throw new Error(`Expected 32-byte pubkey, got ${bytes.length} bytes`);
  }
  return toChecksumAddress(bytesToHex(bytes.slice(0, 20)));
}

/**
 * Compute 4-byte Ethereum/Solidity function selector for a canonical signature.
 */
export function computeFunctionSelector(signature: string): string {
  const hash = keccak_256(new TextEncoder().encode(signature.trim()));
  return "0x" + bytesToHex(hash.slice(0, 4), false);
}

// --- Unit Conversions: TAO <-> Wei (18 dec) <-> Rao (9 dec) <-> u16 (0..65535) ---

export function taoToWei(taoStr: string): bigint {
  return parseDecimalToBigInt(taoStr, 18);
}

export function taoToRao(taoStr: string): bigint {
  return parseDecimalToBigInt(taoStr, 9);
}

export function weiToRao(wei: bigint): { rao: bigint; dustWei: bigint } {
  if (wei < 0n) throw new Error("Wei amount cannot be negative");
  return {
    rao: wei / WEI_PER_RAO,
    dustWei: wei % WEI_PER_RAO,
  };
}

export function raoToWei(rao: bigint): bigint {
  if (rao < 0n) throw new Error("Rao amount cannot be negative");
  return rao * WEI_PER_RAO;
}

export function weiToTaoString(wei: bigint): string {
  return formatBigIntDecimal(wei, 18);
}

export function raoToTaoString(rao: bigint): string {
  return formatBigIntDecimal(rao, 9);
}

export function u16ToNormalized(rawU16: number): {
  ratio: number;
  percent: number;
  basisPoints: number;
} {
  if (!Number.isInteger(rawU16) || rawU16 < 0 || rawU16 > U16_MAX) {
    throw new Error(`u16 value must be an integer between 0 and ${U16_MAX}`);
  }
  const ratio = rawU16 / U16_MAX;
  return {
    ratio,
    percent: ratio * 100,
    basisPoints: Math.round(ratio * 10_000),
  };
}

export function percentToU16(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new Error("Percent must be between 0 and 100");
  }
  return Math.round((percent / 100) * U16_MAX);
}

function parseDecimalToBigInt(input: string, decimals: number): bigint {
  const cleaned = input.trim().replace(/_/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid decimal number: ${input}`);
  }
  const [whole, frac = ""] = cleaned.split(".");
  if (frac.length > decimals) {
    throw new Error(`Too many decimal places (${frac.length} > ${decimals}) for ${input}`);
  }
  const paddedFrac = frac.padEnd(decimals, "0");
  return BigInt(whole + paddedFrac);
}

function formatBigIntDecimal(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const str = abs.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  const frac = str.slice(str.length - decimals).replace(/0+$/, "");
  const sign = negative ? "-" : "";
  return frac ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}
