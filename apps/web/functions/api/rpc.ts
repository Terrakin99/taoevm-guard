/**
 * Cloudflare Pages Function: /api/rpc
 * Read-only JSON-RPC proxy for Bittensor Subtensor EVM Mainnet (964) and Testnet (945)
 * with 20s edge caching (Cache-Control + CF Cache API) and upstream fallback.
 * Strictly blocks write methods (eth_sendRawTransaction, etc.).
 */

interface PagesContext {
  request: Request;
}

const ALLOWED_METHODS = new Set(["eth_call", "eth_chainId", "eth_blockNumber"]);

const NETWORK_ENDPOINTS: Record<string, string[]> = {
  mainnet: [
    "https://lite.chain.opentensor.ai",
    "https://archive.chain.opentensor.ai",
  ],
  testnet: [
    "https://test.chain.opentensor.ai",
  ],
};

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      ...extraHeaders,
    },
  });
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400",
    },
  });
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request } = context;

  let payload: { network?: string; method?: string; params?: unknown[] };
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Request body must be a JSON object" }, 400);
    }
    payload = parsed as { network?: string; method?: string; params?: unknown[] };
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const network = payload.network === "testnet" ? "testnet" : "mainnet";
  const method = String(payload.method ?? "");
  const params = Array.isArray(payload.params) ? payload.params : [];

  if (!ALLOWED_METHODS.has(method)) {
    return jsonResponse(
      { error: `Method '${method}' is not permitted. Read-only methods only: eth_call, eth_chainId, eth_blockNumber.` },
      403
    );
  }

  // Deterministic cache key for 20-second edge caching
  const cacheKeyUrl = new URL(request.url);
  cacheKeyUrl.searchParams.set("n", network);
  cacheKeyUrl.searchParams.set("m", method);
  cacheKeyUrl.searchParams.set("p", JSON.stringify(params));
  const cacheRequest = new Request(cacheKeyUrl.toString(), { method: "GET" });

  const cfCaches = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  if (cfCaches) {
    const cached = await cfCaches.match(cacheRequest);
    if (cached) {
      return cached;
    }
  }

  const endpoints = NETWORK_ENDPOINTS[network];
  const rpcBody = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });

  let lastError = "All RPC endpoints failed";
  for (const endpoint of endpoints) {
    try {
      const upstream = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: rpcBody,
      });
      if (!upstream.ok) {
        lastError = `Upstream ${endpoint} returned HTTP ${upstream.status}`;
        continue;
      }
      const data = await upstream.json();
      const hasRpcError = Boolean(data && typeof data === "object" && "error" in data && data.error);
      const response = jsonResponse(
        { network, endpoint, ...data },
        200,
        {
          "cache-control": hasRpcError ? "no-store" : "public, max-age=20, s-maxage=20",
          "x-taoevm-cache": hasRpcError ? "BYPASS-ERROR" : "MISS",
        }
      );

      if (cfCaches && !hasRpcError) {
        await cfCaches.put(cacheRequest, response.clone());
      }
      return response;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return jsonResponse({ error: lastError }, 502);
}
