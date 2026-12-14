async function cgPing() {
  const key = (process.env.COINGECKO_API_KEY || "").trim();
  const apiType = (process.env.COINGECKO_API_TYPE || "pro").toLowerCase();
  const base =
    apiType === "demo"
      ? "https://api.coingecko.com/api/v3"
      : "https://pro-api.coingecko.com/api/v3";
  const headerName = apiType === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key";
  const headers = { Accept: "application/json" };
  if (key) headers[headerName] = key;

  const r = await fetch(`${base}/ping`, { headers });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok, data };
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  try {
    const cg = await cgPing();
    return res.status(200).json({
      ok: true,
      coingeckoOk: cg.ok,
      attribution: "Data powered by CoinGecko API",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
