import React, { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as WebBrowser from 'expo-web-browser'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { WalletHeaderBar } from '@/components/WalletHeaderBar'
import {
  fetchLegacyReport,
  formatCurrency,
  HEIR_CURRENCIES,
  HeirCurrency,
  LegacyHolding,
  LegacyReportResponse,
} from '@/utils/api'
import { loadPreferredCurrency, savePreferredCurrency } from '@/utils/storage'

export default function LegacyReportScreen() {
  const { account } = useMobileWallet()

  const [currency, setCurrency] = useState<HeirCurrency>('usd')
  const [walletInput, setWalletInput] = useState('')
  const [useSample, setUseSample] = useState(true)
  const [report, setReport] = useState<LegacyReportResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    loadPreferredCurrency().then((c) => setCurrency(c))
  }, [])

  const runAudit = useCallback(
    async (opts?: { forceSample?: boolean; nextCurrency?: HeirCurrency; customAddr?: string }) => {
      const targetCur = opts?.nextCurrency ?? currency
      const sample = opts?.forceSample ?? useSample
      const addr = (opts?.customAddr ?? walletInput).trim() || account?.address.toBase58() || ''

      setLoading(true)
      setErr(null)
      try {
        const res = await fetchLegacyReport({
          wallet: sample ? '' : addr,
          currency: targetCur,
          preset: sample || !addr ? 'longtail-demo' : '',
        })
        setReport(res)
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Failed to load CoinGecko audit')
      } finally {
        setLoading(false)
      }
    },
    [currency, useSample, walletInput, account],
  )

  useEffect(() => {
    runAudit({ forceSample: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function selectCurrency(c: HeirCurrency) {
    setCurrency(c)
    savePreferredCurrency(c)
    runAudit({ nextCurrency: c })
  }

  function statusBadge(status: LegacyHolding['status']) {
    if (status === 'SAFE_FOR_HEIRS') {
      return { text: 'SAFE FOR HEIRS', bg: 'rgba(16,185,129,0.16)', fg: '#34D399' }
    }
    if (status === 'SLIPPAGE_RISK') {
      return { text: 'SLIPPAGE RISK', bg: 'rgba(245,158,11,0.16)', fg: '#FBBF24' }
    }
    return { text: 'ILLIQUID TRAP', bg: 'rgba(239,68,68,0.16)', fg: '#FCA5A5' }
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WalletHeaderBar subtitle="Family Sellability Report" />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Heir Currency Selector */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Heir&apos;s Local Currency (Live CoinGecko FX)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.curRow}>
            {HEIR_CURRENCIES.map((c) => {
              const active = currency === c.code
              return (
                <Pressable
                  key={c.code}
                  onPress={() => selectCurrency(c.code)}
                  style={[styles.curChip, active && styles.curChipActive]}
                >
                  <Text style={[styles.curChipText, active && styles.curChipTextActive]}>
                    {c.symbol} {c.label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>

          <View style={styles.rowGap}>
            <TextInput
              value={walletInput}
              onChangeText={(t) => {
                setWalletInput(t)
                if (t.trim()) setUseSample(false)
              }}
              placeholder={account ? `Connected: ${account.address.toBase58().slice(0, 12)}...` : 'Paste any Solana mainnet wallet...'}
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              style={[styles.input, { flex: 1 }]}
            />
            <Pressable
              onPress={() => {
                setUseSample(false)
                runAudit({ forceSample: false })
              }}
              style={styles.auditBtn}
            >
              <Text style={styles.auditBtnText}>Audit</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => {
              setUseSample(true)
              runAudit({ forceSample: true })
            }}
            style={styles.sampleLink}
          >
            <Text style={styles.sampleLinkText}>Load Sample Long-Tail Portfolio (Live CoinGecko Data)</Text>
          </Pressable>
        </View>

        {loading && (
          <View style={styles.loadingBox}>
            <ActivityIndicator color="#10B981" />
            <Text style={styles.loadingText}>Auditing Solana pools via CoinGecko Pro API...</Text>
          </View>
        )}

        {err && <Text style={styles.errText}>{err}</Text>}

        {report && !loading && (
          <>
            {/* Paper vs Realizable Summary */}
            <View style={styles.summaryCard}>
              <Text style={styles.sourceTag}>
                {report.source === 'sample-mainnet-portfolio'
                  ? 'SAMPLE LONG-TAIL PORTFOLIO • LIVE COINGECKO POOLS'
                  : 'LIVE MAINNET WALLET AUDIT'}
              </Text>
              <View style={styles.summaryRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sumLabel}>Wallet Shows (Paper)</Text>
                  <Text style={styles.sumPaper}>
                    {formatCurrency(report.totals.paperValueFiat, report.currency)}
                  </Text>
                  <Text style={styles.sumSub}>${report.totals.paperValueUsd.toLocaleString()}</Text>
                </View>
                <View style={styles.divider} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.sumLabel}>Family Actually Gets</Text>
                  <Text style={styles.sumReal}>
                    {formatCurrency(report.totals.realizableValueFiat, report.currency)}
                  </Text>
                  <Text style={styles.sumSub}>
                    ${report.totals.realizableValueUsd.toLocaleString()} ({report.totals.flaggedCount} flagged)
                  </Text>
                </View>
              </View>
            </View>

            {/* Token Breakdown */}
            <View style={styles.list}>
              {report.holdings.map((h) => {
                const badge = statusBadge(h.status)
                return (
                  <View key={h.mint} style={styles.tokenCard}>
                    <View style={styles.rowBetween}>
                      <View>
                        <Text style={styles.tokenSym}>{h.symbol}</Text>
                        <Text style={styles.tokenName}>{h.name}</Text>
                      </View>
                      <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.text}</Text>
                      </View>
                    </View>

                    <View style={styles.statsRow}>
                      <Text style={styles.statText}>
                        Paper: {formatCurrency(h.paperValueFiat, report.currency)}
                      </Text>
                      <Text style={styles.statText}>
                        Sellable: {formatCurrency(h.realizableValueFiat, report.currency)}
                      </Text>
                    </View>

                    <View style={styles.statsRow}>
                      <Text style={styles.metaText}>
                        Pool Reserve: ${h.reserveUsd.toLocaleString()}
                      </Text>
                      <Text style={styles.metaText}>
                        GT Score: {h.gtScore !== null ? `${h.gtScore}/100` : 'N/A'}
                      </Text>
                    </View>

                    <Text style={styles.reasonText}>{h.reason}</Text>

                    {h.status !== 'SAFE_FOR_HEIRS' && h.jupiterUrl && (
                      <Pressable
                        onPress={() => WebBrowser.openBrowserAsync(h.jupiterUrl!)}
                        style={styles.jupBtn}
                      >
                        <Text style={styles.jupBtnText}>Consolidate to USDC on Jupiter ↗</Text>
                      </Pressable>
                    )}
                  </View>
                )
              })}
            </View>

            {/* RWA Heir-Safe Destinations */}
            {report.safeRwaTargets.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Heir-Safe Consolidation Targets (CoinGecko)</Text>
                <View style={styles.rwaRow}>
                  {report.safeRwaTargets.slice(0, 4).map((t) => (
                    <View key={t.id} style={styles.rwaPill}>
                      <Text style={styles.rwaSym}>{t.symbol}</Text>
                      <Text style={styles.rwaPrice}>${t.priceUsd.toFixed(2)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Required Disclosure + Attribution */}
            <View style={styles.footerCard}>
              <Text style={styles.disclosure}>{report.metricDisclosure}</Text>
              <Pressable onPress={() => Linking.openURL('https://www.coingecko.com/en/api')}>
                <Text style={styles.attribution}>{report.attribution} ↗</Text>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#06090F' },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  card: {
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  curRow: { gap: 8, paddingVertical: 2 },
  curChip: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#06090F',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  curChipActive: { borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.15)' },
  curChipText: { color: '#94A3B8', fontSize: 12, fontWeight: '800' },
  curChipTextActive: { color: '#34D399' },
  rowGap: { flexDirection: 'row', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: {
    backgroundColor: '#06090F',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#F8FAFC',
    fontSize: 12,
  },
  auditBtn: {
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  auditBtnText: { color: '#06090F', fontSize: 12, fontWeight: '900' },
  sampleLink: { alignSelf: 'flex-start' },
  sampleLinkText: { color: '#FBBF24', fontSize: 11, fontWeight: '700', textDecorationLine: 'underline' },
  loadingBox: { padding: 24, alignItems: 'center', gap: 8 },
  loadingText: { color: '#94A3B8', fontSize: 12 },
  errText: { color: '#FCA5A5', fontSize: 12, textAlign: 'center' },
  summaryCard: {
    backgroundColor: '#0D1726',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.35)',
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  sourceTag: { color: '#34D399', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  divider: { width: 1, height: 48, backgroundColor: '#1E293B' },
  sumLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  sumPaper: { color: '#CBD5E1', fontSize: 21, fontWeight: '900', marginTop: 2 },
  sumReal: { color: '#10B981', fontSize: 21, fontWeight: '900', marginTop: 2 },
  sumSub: { color: '#64748B', fontSize: 11, marginTop: 2 },
  list: { gap: 10 },
  tokenCard: {
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  tokenSym: { color: '#F8FAFC', fontSize: 15, fontWeight: '900' },
  tokenName: { color: '#64748B', fontSize: 11 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 10, fontWeight: '900' },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  statText: { color: '#E2E8F0', fontSize: 12, fontWeight: '700' },
  metaText: { color: '#94A3B8', fontSize: 11 },
  reasonText: { color: '#94A3B8', fontSize: 11, lineHeight: 16, marginTop: 2 },
  jupBtn: {
    marginTop: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.45)',
    paddingVertical: 8,
    alignItems: 'center',
  },
  jupBtnText: { color: '#FBBF24', fontSize: 12, fontWeight: '800' },
  rwaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rwaPill: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#06090F',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  rwaSym: { color: '#F8FAFC', fontSize: 12, fontWeight: '800' },
  rwaPrice: { color: '#34D399', fontSize: 11, fontWeight: '700' },
  footerCard: { gap: 6, paddingHorizontal: 4 },
  disclosure: { color: '#64748B', fontSize: 11, lineHeight: 16 },
  attribution: { color: '#34D399', fontSize: 12, fontWeight: '800' },
})
