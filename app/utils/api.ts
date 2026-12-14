import { API_BASE_URL } from '@/utils/still-here-program'

export type HeirCurrency = 'usd' | 'ngn' | 'eur' | 'gbp' | 'jpy' | 'inr' | 'php' | 'cad' | 'brl' | 'kes'

export const HEIR_CURRENCIES: Array<{ code: HeirCurrency; symbol: string; label: string }> = [
  { code: 'usd', symbol: '$', label: 'USD' },
  { code: 'ngn', symbol: '₦', label: 'NGN' },
  { code: 'eur', symbol: '€', label: 'EUR' },
  { code: 'gbp', symbol: '£', label: 'GBP' },
  { code: 'jpy', symbol: '¥', label: 'JPY' },
  { code: 'inr', symbol: '₹', label: 'INR' },
  { code: 'php', symbol: '₱', label: 'PHP' },
  { code: 'cad', symbol: 'C$', label: 'CAD' },
  { code: 'brl', symbol: 'R$', label: 'BRL' },
  { code: 'kes', symbol: 'KSh', label: 'KES' },
]

export function formatCurrency(amount: number, currency: HeirCurrency): string {
  const cfg = HEIR_CURRENCIES.find((c) => c.code === currency) ?? HEIR_CURRENCIES[0]
  const noDec = currency === 'jpy' || currency === 'ngn' || currency === 'kes' || currency === 'inr'
  const rounded = noDec && Math.abs(amount) >= 10 ? Math.round(amount) : Math.round(amount * 100) / 100
  return `${cfg.symbol}${rounded.toLocaleString('en-US')}`
}

export interface LegacyHolding {
  mint: string
  symbol: string
  name: string
  balance: number
  priceUsd: number
  paperValueUsd: number
  realizableValueUsd: number
  paperValueFiat: number
  realizableValueFiat: number
  reserveUsd: number
  volume24hUsd: number
  gtScore: number | null
  holdersCount: number | null
  status: 'SAFE_FOR_HEIRS' | 'SLIPPAGE_RISK' | 'ILLIQUID_TRAP'
  reason: string
  jupiterUrl: string | null
}

export interface LegacyReportResponse {
  wallet: string
  source: 'live-mainnet-wallet' | 'sample-mainnet-portfolio'
  currency: HeirCurrency
  usdToCurrencyRate: number
  devnetSolBalance: number
  solPriceUsd: number
  solPriceFiat: number
  paxGoldUsd: number
  totals: {
    paperValueUsd: number
    realizableValueUsd: number
    atRiskUsd: number
    paperValueFiat: number
    realizableValueFiat: number
    flaggedCount: number
  }
  holdings: LegacyHolding[]
  safeRwaTargets: Array<{ id: string; symbol: string; name: string; priceUsd: number }>
  metricDisclosure: string
  attribution: string
  updatedAt: string
}

export async function fetchLegacyReport(params: {
  wallet?: string
  currency: HeirCurrency
  preset?: 'longtail-demo' | ''
}): Promise<LegacyReportResponse> {
  const qs = new URLSearchParams({
    currency: params.currency,
    fallbackDemo: '1',
  })
  if (params.wallet) qs.set('wallet', params.wallet)
  if (params.preset) qs.set('preset', params.preset)

  const res = await fetch(`${API_BASE_URL}/api/legacy-report?${qs.toString()}`)
  const data = await res.json()
  if (!res.ok || data.error) {
    throw new Error(data.error || `API returned ${res.status}`)
  }
  return data as LegacyReportResponse
}
