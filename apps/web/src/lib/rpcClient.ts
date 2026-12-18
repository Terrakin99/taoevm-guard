export type SubtensorNetwork = "mainnet" | "testnet";

export const NETWORK_INFO: Record<
  SubtensorNetwork,
  { label: string; chainId: number; chainIdHex: string; rpcUrl: string }
> = {
  mainnet: {
    label: "Mainnet (Chain 964)",
    chainId: 964,
    chainIdHex: "0x3c4",
    rpcUrl: "https://lite.chain.opentensor.ai",
  },
  testnet: {
    label: "Testnet (Chain 945)",
    chainId: 945,
    chainIdHex: "0x3b1",
    rpcUrl: "https://test.chain.opentensor.ai",
  },
};

export interface RpcCallOutcome {
  result: string;
  endpoint: string;
  viaProxy: boolean;
  latencyMs: number;
}

/**
 * Calls /api/rpc (Cloudflare Pages Function with 20s edge cache) first,
 * and falls back to the direct public Subtensor EVM RPC when running locally under `vite dev`/`vite preview`.
 */
export async function executeReadRpc(
  network: SubtensorNetwork,
  method: "eth_call" | "eth_chainId" | "eth_blockNumber",
  params: unknown[]
): Promise<RpcCallOutcome> {
  const start = performance.now();

  // 1. Try Cloudflare Pages Function proxy
  try {
    const proxyRes = await fetch("/api/rpc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ network, method, params }),
    });
    const contentType = proxyRes.headers.get("content-type") ?? "";
    if (proxyRes.ok && contentType.includes("application/json")) {
      const data = (await proxyRes.json()) as {
        result?: string;
        endpoint?: string;
        error?: { message?: string } | string;
      };
      if (data.error) {
        const msg = typeof data.error === "string" ? data.error : data.error.message ?? "RPC error";
        throw new Error(msg);
      }
      if (typeof data.result === "string") {
        return {
          result: data.result,
          endpoint: data.endpoint ?? NETWORK_INFO[network].rpcUrl,
          viaProxy: true,
          latencyMs: Math.round(performance.now() - start),
        };
      }
    }
  } catch {
    // Fall through to direct public RPC (local Vite dev/preview has no CF Functions runtime)
  }

  // 2. Direct zero-key public RPC fallback
  const directUrl = NETWORK_INFO[network].rpcUrl;
  const directRes = await fetch(directUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  if (!directRes.ok) {
    throw new Error(`RPC returned HTTP ${directRes.status}`);
  }
  const directData = (await directRes.json()) as {
    result?: string;
    error?: { message?: string };
  };
  if (directData.error) {
    throw new Error(directData.error.message ?? "Subtensor RPC error");
  }
  if (typeof directData.result !== "string") {
    throw new Error("RPC response missing result field");
  }

  return {
    result: directData.result,
    endpoint: directUrl,
    viaProxy: false,
    latencyMs: Math.round(performance.now() - start),
  };
}
