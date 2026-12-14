const SUPPORTED_CURRENCIES = ["usd", "ngn", "eur", "gbp", "jpy", "inr", "php", "cad", "brl", "kes"];
const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// Real Solana mainnet SPL tokens spanning blue-chip, mid-cap, and illiquid/dead long-tail tokens
// Used ONLY when preset=longtail-demo or explicitly requested when testing an empty devnet wallet.
const SAMPLE_LONGTAIL_BASKET = [
  {
    mint: USDC_MINT,
    symbol: "USDC",
    name: "USD Coin",
    balance: 1450,
  },
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    balance: 28000000,
  },
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    balance: 620,
  },
  {
    mint: "5z3EqYQo9HiCEs3R84RCDMu2n7anpDMxRhdK8PSWmrRC",
    symbol: "PONKE",
    name: "Ponke",
    balance: 18000,
  },
  {
    mint: "59aJ4KJaFwvJGcUFTwj2XF4U8zEcLxS112EafV2jpump",
    symbol: "UP",
    name: "UP (Long-Tail Pool)",
    balance: 8000000,
  },
  {
    mint: "4CvVh1yYcYmPuXGSoqcUhQRub5ru27Wh5k9KfVsibR9d",
    symbol: "LUCKYSNA",
    name: "LUCKYSNA (Thin Long-Tail)",
    balance: 450000000,
  },
];

async function cgFetch(path) {
  const key = (process.env.COINGECKO_API_KEY || "").trim();
  const apiType = (process.env.COINGECKO_API_TYPE || "pro").toLowerCase();
  const attempts =
    apiType === "demo"
      ? [
          { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
          { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
        ]
      : [
          { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
          { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
        ];

  let lastErr = null;
  for (const att of attempts) {
    const headers = { Accept: "application/json" };
    if (key) headers[att.header] = key;
    const r = await fetch(`${att.base}${path}`, { headers });
    if (r.status === 401 || r.status === 403) {
      lastErr = new Error(`CoinGecko ${att.base} status ${r.status}`);
      continue;
    }
    if (!r.ok) {
      const txt = await r.text().catch(() => "");
      throw new Error(`CoinGecko ${r.status}: ${txt.slice(0, 140)}`);
    }
    return await r.json();
  }
  throw lastErr || new Error("CoinGecko fetch failed");
}

async function solanaRpc(url, method, params) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await r.json();
  if (json.error) throw new Error(json.error.message || "Solana RPC error");
  return json.result;
}

async function fetchWalletHoldings(wallet) {
  const mainnetUrl = "https://api.mainnet-beta.solana.com";
  const devnetUrl = "https://api.devnet.solana.com";

  const [mainBalRes, devBalRes, tok1Res, tok2Res] = await Promise.allSettled([
    solanaRpc(mainnetUrl, "getBalance", [wallet, { commitment: "confirmed" }]),
    solanaRpc(devnetUrl, "getBalance", [wallet, { commitment: "confirmed" }]),
    solanaRpc(mainnetUrl, "getParsedTokenAccountsByOwner", [
      wallet,
      { programId: TOKEN_PROGRAM_ID },
      { encoding: "jsonParsed" },
    ]),
    solanaRpc(mainnetUrl, "getParsedTokenAccountsByOwner", [
      wallet,
      { programId: TOKEN_2022_PROGRAM_ID },
      { encoding: "jsonParsed" },
    ]),
  ]);

  const mainnetSol =
    mainBalRes.status === "fulfilled" ? (mainBalRes.value?.value || 0) / 1e9 : 0;
  const devnetSol =
    devBalRes.status === "fulfilled" ? (devBalRes.value?.value || 0) / 1e9 : 0;

  const byMint = new Map();
  for (const res of [tok1Res, tok2Res]) {
    if (res.status !== "fulfilled" || !Array.isArray(res.value?.value)) continue;
    for (const acc of res.value.value) {
      const info = acc?.account?.data?.parsed?.info;
      const mint = info?.mint;
      const uiAmount = Number(info?.tokenAmount?.uiAmount || 0);
      if (!mint || uiAmount <= 0) continue;
      byMint.set(mint, (byMint.get(mint) || 0) + uiAmount);
    }
  }

  return {
    mainnetSol,
    devnetSol,
    splBalances: Array.from(byMint.entries()).map(([mint, balance]) => ({ mint, balance })),
  };
}

function classifyHolding({ symbol, priceUsd, reserveUsd, vol24Usd, gtScore, isHoneypot, paperValueUsd }) {
  if (isHoneypot) {
    return {
      status: "ILLIQUID_TRAP",
      realizabilityFactor: 0,
      reason: "Flagged as potential honeypot by on-chain security checks — heirs likely cannot sell.",
    };
  }
  if (symbol === "SOL" || symbol === "USDC" || symbol === "USDT") {
    return {
      status: "SAFE_FOR_HEIRS",
      realizabilityFactor: 1,
      reason: "Deeply liquid core asset — heirs can cash out or hold safely.",
    };
  }
  if (!priceUsd || priceUsd <= 0 || reserveUsd < 10_000 || vol24Usd < 2_500) {
    return {
      status: "ILLIQUID_TRAP",
      realizabilityFactor: 0.1,
      reason: `Thin pool liquidity ($${Math.round(reserveUsd).toLocaleString()} reserve / $${Math.round(vol24Usd).toLocaleString()} 24h vol) — heirs face severe slippage or stuck exit.`,
    };
  }
  if (reserveUsd < 600_000 || (gtScore !== null && gtScore < 45) || (paperValueUsd > reserveUsd * 0.1)) {
    return {
      status: "SLIPPAGE_RISK",
      realizabilityFactor: 0.65,
      reason: "Moderate pool depth or GT risk — consider consolidating into USDC or Tokenized Gold before leaving for heirs.",
    };
  }
  return {
    status: "SAFE_FOR_HEIRS",
    realizabilityFactor: 0.98,
    reason: "Healthy DEX pool depth and 24h trading volume on Solana.",
  };
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const wallet = (url.searchParams.get("wallet") || "").trim();
    const rawCur = (url.searchParams.get("currency") || "usd").toLowerCase();
    const currency = SUPPORTED_CURRENCIES.includes(rawCur) ? rawCur : "usd";
    const preset = (url.searchParams.get("preset") || "").trim();
    const fallbackDemo = url.searchParams.get("fallbackDemo") === "1";

    let source = "sample-mainnet-portfolio";
    let mainnetSol = 4.25;
    let devnetSol = 0;
    let splHoldings = SAMPLE_LONGTAIL_BASKET;

    if (wallet && preset !== "longtail-demo") {
      const live = await fetchWalletHoldings(wallet);
      devnetSol = live.devnetSol;
      if (live.mainnetSol > 0 || live.splBalances.length > 0) {
        source = "live-mainnet-wallet";
        mainnetSol = live.mainnetSol;
        splHoldings = live.splBalances.slice(0, 20).map((b) => ({
          mint: b.mint,
          symbol: b.mint.slice(0, 4) + "...",
          name: "Solana SPL Token",
          balance: b.balance,
        }));
      } else if (!fallbackDemo) {
        source = "live-mainnet-wallet";
        mainnetSol = 0;
        splHoldings = [];
      }
    }

    const vsList = SUPPORTED_CURRENCIES.join(",");
    const [simplePrices, tokenizedStocks] = await Promise.all([
      cgFetch(`/simple/price?ids=solana,usd-coin,pax-gold&vs_currencies=${vsList}&include_24hr_change=true`),
      cgFetch(`/coins/markets?vs_currency=usd&category=tokenized-stock&order=market_cap_desc&per_page=4&page=1`).catch(() => []),
    ]);

    const solUsd = simplePrices?.solana?.usd || 0;
    const solFiat = simplePrices?.solana?.[currency] || solUsd;
    const usdToCur = solUsd > 0 && solFiat > 0 ? solFiat / solUsd : (simplePrices?.["usd-coin"]?.[currency] || 1);

    const mintsToQuery = splHoldings.map((h) => h.mint).filter(Boolean).slice(0, 20);
    const onchainMap = new Map();
    if (mintsToQuery.length > 0) {
      const encoded = encodeURIComponent(mintsToQuery.join(","));
      const multi = await cgFetch(`/onchain/networks/solana/tokens/multi/${encoded}?include=top_pools`).catch(() => ({ data: [] }));
      for (const item of multi?.data || []) {
        const attr = item?.attributes || {};
        if (attr.address) onchainMap.set(attr.address, attr);
      }
    }

    // Fetch /info for up to 5 non-stable tokens to enrich with gt_score & holders
    const infoMap = new Map();
    const infoTargets = mintsToQuery.filter((m) => m !== USDC_MINT && m !== SOL_MINT).slice(0, 5);
    await Promise.allSettled(
      infoTargets.map(async (mint) => {
        const inf = await cgFetch(`/onchain/networks/solana/tokens/${mint}/info`);
        if (inf?.data?.attributes) infoMap.set(mint, inf.data.attributes);
      })
    );

    const holdings = [];

    if (mainnetSol > 0) {
      const paperUsd = mainnetSol * solUsd;
      holdings.push({
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        balance: Math.round(mainnetSol * 10000) / 10000,
        priceUsd: solUsd,
        paperValueUsd: Math.round(paperUsd * 100) / 100,
        realizableValueUsd: Math.round(paperUsd * 100) / 100,
        paperValueFiat: Math.round(paperUsd * usdToCur * 100) / 100,
        realizableValueFiat: Math.round(paperUsd * usdToCur * 100) / 100,
        reserveUsd: 1_000_000_000,
        volume24hUsd: 1_000_000_000,
        gtScore: 95,
        holdersCount: null,
        status: "SAFE_FOR_HEIRS",
        reason: "Native Solana asset with deep global liquidity.",
        jupiterUrl: null,
      });
    }

    for (const h of splHoldings) {
      const oc = onchainMap.get(h.mint) || {};
      const inf = infoMap.get(h.mint) || {};
      const symbol = (oc.symbol || inf.symbol || h.symbol || "TOKEN").toUpperCase();
      const name = oc.name || inf.name || h.name || "Solana Token";
      const priceUsd =
        Number(oc.price_usd || 0) ||
        (h.mint === USDC_MINT ? Number(simplePrices?.["usd-coin"]?.usd || 1) : 0);
      const reserveUsd = Number(oc.total_reserve_in_usd || 0);
      const vol24Usd = Number(oc.volume_usd?.h24 || 0);
      const gtScore = typeof inf.gt_score === "number" ? Math.round(inf.gt_score * 10) / 10 : null;
      const holdersCount = typeof inf.holders?.count === "number" ? inf.holders.count : null;
      const isHoneypot = inf.is_honeypot === true || String(inf.is_honeypot || "").toLowerCase() === "yes";

      const paperValueUsd = h.balance * priceUsd;
      const verdict = classifyHolding({
        symbol,
        priceUsd,
        reserveUsd,
        vol24Usd,
        gtScore,
        isHoneypot,
        paperValueUsd,
      });
      const realizableValueUsd = paperValueUsd * verdict.realizabilityFactor;

      holdings.push({
        mint: h.mint,
        symbol,
        name,
        balance: h.balance,
        priceUsd,
        paperValueUsd: Math.round(paperUsdSafe(paperValueUsd) * 100) / 100,
        realizableValueUsd: Math.round(paperUsdSafe(realizableValueUsd) * 100) / 100,
        paperValueFiat: Math.round(paperUsdSafe(paperValueUsd) * usdToCur * 100) / 100,
        realizableValueFiat: Math.round(paperUsdSafe(realizableValueUsd) * usdToCur * 100) / 100,
        reserveUsd: Math.round(reserveUsd),
        volume24hUsd: Math.round(vol24Usd),
        gtScore,
        holdersCount,
        status: verdict.status,
        reason: verdict.reason,
        jupiterUrl:
          h.mint === USDC_MINT
            ? null
            : `https://jup.ag/swap/${h.mint}-${USDC_MINT}`,
      });
    }

    // Add an illustrative illiquid long-tail warning item ONLY in sample-mainnet-portfolio if every sample token stayed deep,
    // actually let's sort by risk/value and compute totals cleanly from real queried holdings.
    const totalPaperUsd = holdings.reduce((s, x) => s + x.paperValueUsd, 0);
    const totalRealizableUsd = holdings.reduce((s, x) => s + x.realizableValueUsd, 0);

    return res.status(200).json({
      wallet: wallet || "sample-longtail-demo",
      source,
      currency,
      usdToCurrencyRate: Math.round(usdToCur * 10000) / 10000,
      devnetSolBalance: Math.round(devnetSol * 10000) / 10000,
      solPriceUsd: solUsd,
      solPriceFiat: solFiat,
      paxGoldUsd: simplePrices?.["pax-gold"]?.usd || 0,
      totals: {
        paperValueUsd: Math.round(totalPaperUsd * 100) / 100,
        realizableValueUsd: Math.round(totalRealizableUsd * 100) / 100,
        atRiskUsd: Math.round(Math.max(0, totalPaperUsd - totalRealizableUsd) * 100) / 100,
        paperValueFiat: Math.round(totalPaperUsd * usdToCur * 100) / 100,
        realizableValueFiat: Math.round(totalRealizableUsd * usdToCur * 100) / 100,
        flaggedCount: holdings.filter((x) => x.status !== "SAFE_FOR_HEIRS").length,
      },
      holdings,
      safeRwaTargets: [
        { id: "usd-coin", symbol: "USDC", name: "USD Coin", priceUsd: simplePrices?.["usd-coin"]?.usd || 1 },
        { id: "pax-gold", symbol: "PAXG", name: "PAX Gold (Tokenized Gold)", priceUsd: simplePrices?.["pax-gold"]?.usd || 0 },
        ...tokenizedStocks.slice(0, 3).map((t) => ({
          id: t.id,
          symbol: (t.symbol || "").toUpperCase(),
          name: t.name,
          priceUsd: t.current_price,
        })),
      ],
      metricDisclosure:
        "Heir Sellability Status (SAFE_FOR_HEIRS / SLIPPAGE_RISK / ILLIQUID_TRAP) is computed by Still Here from CoinGecko pool reserve, 24h volume, and GT Score data and is not a CoinGecko official rating.",
      attribution: "Data powered by CoinGecko API",
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function paperUsdSafe(n) {
  return Number.isFinite(n) ? n : 0;
}
