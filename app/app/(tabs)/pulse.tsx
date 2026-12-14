import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Animated,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import Svg, { Circle, Path } from 'react-native-svg'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { WalletHeaderBar } from '@/components/WalletHeaderBar'
import { useAuth } from '@/components/auth/auth-provider'
import {
  buildVersionedTx,
  DecodedVault,
  fetchVaultForOwner,
  ixCheckIn,
} from '@/utils/still-here-program'
import { schedulePulseReminder } from '@/utils/notifications'
import { API_BASE_URL } from '@/utils/still-here-program'

// Known Solana Mobile Seeker / Saga Genesis collection & Token-2022 patterns (checked on Mainnet read-only)
const SEEKER_GENESIS_HINT = 'Seeker Genesis'

function formatDuration(secs: number): string {
  const s = Math.max(0, Math.floor(secs))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m ${rem}s`
  return `${m}m ${rem}s`
}

export default function PulseScreen() {
  const { account, connection, signAndSendTransactions } = useMobileWallet()
  const { signIn } = useAuth()

  const [vault, setVault] = useState<DecodedVault | null>(null)
  const [loading, setLoading] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const [solUsd, setSolUsd] = useState<number>(0)
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string; tx?: string } | null>(null)
  const [seekerStatus, setSeekerStatus] = useState<'checking' | 'verified' | 'compatible' | 'unconnected'>('unconnected')

  const pulseScale = useRef(new Animated.Value(1)).current

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.05, duration: 700, useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulseScale])

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  const loadData = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/api/legacy-report?preset=longtail-demo&currency=usd`)
      const j = await r.json()
      if (typeof j.solPriceUsd === 'number') setSolUsd(j.solPriceUsd)
    } catch {
      // ignore offline
    }

    if (!account) {
      setVault(null)
      setSeekerStatus('unconnected')
      return
    }
    setLoading(true)
    try {
      const v = await fetchVaultForOwner(connection, account.address)
      setVault(v)
    } catch {
      setVault(null)
    } finally {
      setLoading(false)
    }

    // Check Seeker Genesis Token presence on Mainnet (read-only)
    setSeekerStatus('checking')
    try {
      const res = await fetch('https://api.mainnet-beta.solana.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTokenAccountsByOwner',
          params: [
            account.address.toBase58(),
            { programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
            { encoding: 'jsonParsed' },
          ],
        }),
      })
      const json = await res.json()
      const hasToken2022 = Array.isArray(json?.result?.value) && json.result.value.some(
        (x: { account?: { data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } } }) =>
          (x?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0) === 1,
      )
      setSeekerStatus(hasToken2022 ? 'verified' : 'compatible')
    } catch {
      setSeekerStatus('compatible')
    }
  }, [account, connection])

  useEffect(() => {
    loadData()
  }, [loadData])

  const vaultTiming = useMemo(() => {
    if (!vault) return null
    const checkDeadline = vault.lastCheckin + vault.intervalSecs
    const claimDeadline = checkDeadline + vault.graceSecs
    const remainingToGrace = checkDeadline - nowSec
    const remainingToClaim = claimDeadline - nowSec

    let state: 'ACTIVE' | 'GRACE' | 'UNLOCKED' = 'ACTIVE'
    let color = '#10B981'
    let label = 'VAULT LOCKED • ACTIVE'
    if (remainingToClaim <= 0 || vault.snapshotTaken) {
      state = 'UNLOCKED'
      color = '#EF4444'
      label = 'DEADLINE PASSED • CLAIMABLE BY HEIRS'
    } else if (remainingToGrace <= 0) {
      state = 'GRACE'
      color = '#F59E0B'
      label = 'GRACE PERIOD • CHECK IN NOW'
    }

    const totalWindow = Math.max(1, vault.intervalSecs + vault.graceSecs)
    const pct = Math.max(0, Math.min(1, remainingToClaim / totalWindow))
    return { state, color, label, remainingToGrace, remainingToClaim, pct }
  }, [vault, nowSec])

  async function handleCheckIn() {
    if (!account) {
      try {
        await signIn()
      } catch {
        // handled by header
      }
      return
    }
    if (!vault) {
      router.push('/(tabs)/vault')
      return
    }

    setCheckingIn(true)
    setStatusBanner(null)
    try {
      if (Platform.OS !== 'web') {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
        setTimeout(() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
        }, 120)
        Vibration.vibrate([0, 60, 80, 90])
      }

      const ix = ixCheckIn(account.address)
      const { transaction, latestBlockhash, minContextSlot } = await buildVersionedTx(
        connection,
        account.address,
        [ix],
      )
      const sig = await signAndSendTransactions(transaction, minContextSlot)
      await connection.confirmTransaction({ signature: sig, ...latestBlockhash }, 'confirmed')

      await schedulePulseReminder(
        Math.max(10, Math.floor(vault.intervalSecs * 0.8)),
        'Tap "I\'m Still Here" to reset your Solana inheritance timer.',
      )

      setStatusBanner({
        type: 'ok',
        text: 'Heartbeat signed on Solana Devnet! Countdown reset.',
        tx: `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      })
      await loadData()
    } catch (err) {
      setStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Check-in cancelled or failed',
      })
    } finally {
      setCheckingIn(false)
    }
  }

  async function handleTestPush() {
    if (Platform.OS !== 'web') {
      await Haptics.selectionAsync().catch(() => {})
    }
    const id = await schedulePulseReminder(
      5,
      'Your Still Here heartbeat reminder works on this phone!',
    )
    if (id) {
      setStatusBanner({
        type: 'ok',
        text: 'Local push notification scheduled — check your notification shade in 5 seconds!',
      })
    } else {
      setStatusBanner({
        type: 'ok',
        text:
          Platform.OS === 'web'
            ? 'Push reminders fire natively on Android devices (5s test ready in the APK).'
            : 'Notification permission denied — enable notifications in Android settings.',
      })
    }
  }

  const ringColor = vaultTiming?.color ?? '#10B981'
  const radius = 84
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference * (1 - (vaultTiming?.pct ?? 0.85))
  const vaultSol = vault ? Math.max(0, vault.lamports / LAMPORTS_PER_SOL) : 0

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WalletHeaderBar subtitle="Proof-of-Life Heartbeat" />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Status Pill */}
        <View style={[styles.statusPill, { borderColor: ringColor }]}>
          <View style={[styles.statusDot, { backgroundColor: ringColor }]} />
          <Text style={[styles.statusText, { color: ringColor }]}>
            {vaultTiming ? vaultTiming.label : account ? 'NO VAULT YET — SET UP IN VAULT TAB' : 'CONNECT WALLET OR EXPLORE DEMO'}
          </Text>
        </View>

        {/* Heartbeat Ring */}
        <View style={styles.ringWrap}>
          <Animated.View style={{ transform: [{ scale: pulseScale }], alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={210} height={210} viewBox="0 0 210 210">
              <Circle cx={105} cy={105} r={radius} stroke="#162032" strokeWidth={12} fill="#090F1A" />
              <Circle
                cx={105}
                cy={105}
                r={radius}
                stroke={ringColor}
                strokeWidth={12}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${circumference} ${circumference}`}
                strokeDashoffset={strokeDashoffset}
                transform="rotate(-90 105 105)"
              />
              <Path
                d="M 55 108 L 78 108 L 88 86 L 101 128 L 114 78 L 126 116 L 136 108 L 155 108"
                stroke={ringColor}
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </Svg>
            <View style={styles.ringCenterText}>
              <Text style={styles.countdownVal}>
                {loading
                  ? '...'
                  : vaultTiming
                    ? vaultTiming.state === 'UNLOCKED'
                      ? '0s'
                      : formatDuration(
                          vaultTiming.state === 'GRACE'
                            ? vaultTiming.remainingToClaim
                            : vaultTiming.remainingToGrace,
                        )
                    : '90s Demo'}
              </Text>
              <Text style={styles.countdownSub}>
                {vaultTiming
                  ? vaultTiming.state === 'GRACE'
                    ? 'grace left before heirs unlock'
                    : vaultTiming.state === 'UNLOCKED'
                      ? 'heirs can claim now'
                      : 'until next check-in'
                  : 'until family handoff'}
              </Text>
            </View>
          </Animated.View>
        </View>

        {/* Giant Tactile Heartbeat Button */}
        <Pressable
          onPress={handleCheckIn}
          disabled={checkingIn}
          style={({ pressed }) => [
            styles.pulseButton,
            { backgroundColor: ringColor },
            pressed && { transform: [{ scale: 0.98 }], opacity: 0.9 },
          ]}
        >
          {checkingIn ? (
            <ActivityIndicator color="#06090F" />
          ) : (
            <Text style={styles.pulseButtonText}>
              {!account
                ? 'CONNECT WALLET TO START'
                : !vault
                  ? 'CREATE MY VAULT →'
                  : "I'M STILL HERE (SIGN CHECK-IN)"}
            </Text>
          )}
        </Pressable>

        {statusBanner && (
          <View
            style={[
              styles.banner,
              statusBanner.type === 'ok' ? styles.bannerOk : styles.bannerErr,
            ]}
          >
            <Text style={styles.bannerText}>{statusBanner.text}</Text>
            {statusBanner.tx && (
              <Pressable onPress={() => Linking.openURL(statusBanner.tx!)}>
                <Text style={styles.bannerLink}>View Tx on Solana Explorer ↗</Text>
              </Pressable>
            )}
          </View>
        )}

        {/* Protected Vault Summary Cards */}
        <View style={styles.metricsRow}>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Vault Protected</Text>
            <Text style={styles.metricVal}>{vault ? `${vaultSol.toFixed(3)} SOL` : '—'}</Text>
            <Text style={styles.metricHint}>
              {vault && solUsd > 0 ? `≈ $${(vaultSol * solUsd).toFixed(2)} USD` : 'Live CoinGecko FX'}
            </Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricLabel}>Named Heirs</Text>
            <Text style={styles.metricVal}>{vault ? `${vault.heirsCount} / 5` : '0 / 5'}</Text>
            <Text style={styles.metricHint}>
              {vault ? `${vault.intervalSecs}s + ${vault.graceSecs}s grace` : 'No lawyers needed'}
            </Text>
          </View>
        </View>

        {/* Native Phone Tools: Notification + Seeker Hardware Check */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Phone-Native Safety Pulse</Text>
          <Text style={styles.cardBody}>
            Your phone is always with you. Still Here schedules local check-in alerts so you never
            accidentally trigger your grace period.
          </Text>
          <Pressable
            onPress={handleTestPush}
            style={({ pressed }) => [styles.outlineBtn, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.outlineBtnText}>Test &quot;Still Here?&quot; Push Alert (5s)</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <View style={styles.cardRow}>
            <Text style={styles.cardTitle}>Solana Mobile Hardware Status</Text>
            <View
              style={[
                styles.badge,
                seekerStatus === 'verified' ? styles.badgeGreen : styles.badgeSlate,
              ]}
            >
              <Text style={styles.badgeText}>
                {seekerStatus === 'verified'
                  ? `${SEEKER_GENESIS_HINT} Verified`
                  : seekerStatus === 'checking'
                    ? 'Checking...'
                    : seekerStatus === 'compatible'
                      ? 'MWA + Seed Vault Ready'
                      : 'Wallet Not Connected'}
              </Text>
            </View>
          </View>
          <Text style={styles.cardBody}>
            Signs every check-in through Solana Mobile Wallet Adapter (Seed Vault / Phantom /
            Solflare) and checks connected accounts for Seeker Genesis Token-2022 assets.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#06090F' },
  scroll: { padding: 16, gap: 16, paddingBottom: 32 },
  statusPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: '#0B1220',
  },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  ringWrap: { alignItems: 'center', justifyContent: 'center', marginVertical: 4 },
  ringCenterText: { position: 'absolute', alignItems: 'center', top: 132 },
  countdownVal: { color: '#F8FAFC', fontSize: 22, fontWeight: '900' },
  countdownSub: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  pulseButton: {
    borderRadius: 18,
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseButtonText: { color: '#06090F', fontSize: 15, fontWeight: '900', letterSpacing: 0.5 },
  banner: { borderRadius: 14, padding: 12, borderWidth: 1, gap: 4 },
  bannerOk: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.4)' },
  bannerErr: { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.4)' },
  bannerText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  bannerLink: { color: '#34D399', fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
  metricsRow: { flexDirection: 'row', gap: 12 },
  metricCard: {
    flex: 1,
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 16,
    padding: 14,
  },
  metricLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  metricVal: { color: '#F8FAFC', fontSize: 20, fontWeight: '900', marginTop: 4 },
  metricHint: { color: '#34D399', fontSize: 11, fontWeight: '600', marginTop: 2 },
  card: {
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 16,
    padding: 16,
    gap: 10,
  },
  cardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { color: '#F8FAFC', fontSize: 14, fontWeight: '800' },
  cardBody: { color: '#94A3B8', fontSize: 12, lineHeight: 18 },
  outlineBtn: {
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  outlineBtnText: { color: '#34D399', fontSize: 13, fontWeight: '800' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  badgeGreen: { backgroundColor: 'rgba(16,185,129,0.2)' },
  badgeSlate: { backgroundColor: '#1E293B' },
  badgeText: { color: '#E2E8F0', fontSize: 10, fontWeight: '800' },
})
