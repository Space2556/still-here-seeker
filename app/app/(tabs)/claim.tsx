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
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { WalletHeaderBar } from '@/components/WalletHeaderBar'
import { useAuth } from '@/components/auth/auth-provider'
import {
  buildVersionedTx,
  DecodedVault,
  fetchVaultForOwner,
  ixClaimInheritance,
} from '@/utils/still-here-program'
import { ellipsify } from '@/utils/ellipsify'
import { API_BASE_URL } from '@/utils/still-here-program'
import { loadLastOwnerAddress } from '@/utils/storage'

export default function ClaimScreen() {
  const { account, connection, signAndSendTransactions } = useMobileWallet()
  const { signIn } = useAuth()

  const [ownerInput, setOwnerInput] = useState('')
  const [vault, setVault] = useState<DecodedVault | null>(null)
  const [loading, setLoading] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [solUsd, setSolUsd] = useState(0)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string; tx?: string } | null>(null)

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    loadLastOwnerAddress().then((saved) => {
      if (saved) setOwnerInput(saved)
      else if (account) setOwnerInput(account.address.toBase58())
    })
    fetch(`${API_BASE_URL}/api/legacy-report?preset=longtail-demo&currency=usd`)
      .then((r) => r.json())
      .then((j) => {
        if (typeof j.solPriceUsd === 'number') setSolUsd(j.solPriceUsd)
      })
      .catch(() => {})
  }, [account])

  const lookupVault = useCallback(
    async (addrOverride?: string) => {
      const target = (addrOverride ?? ownerInput).trim()
      if (!target) {
        setStatusMsg({ type: 'err', text: 'Enter the Vault Owner Solana address to inspect.' })
        return
      }
      setLoading(true)
      setStatusMsg(null)
      try {
        const ownerPk = new PublicKey(target)
        const v = await fetchVaultForOwner(connection, ownerPk)
        setVault(v)
        if (!v) {
          setStatusMsg({ type: 'err', text: 'No Still Here vault found on Devnet for this address.' })
        }
      } catch (e) {
        setVault(null)
        setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Invalid address' })
      } finally {
        setLoading(false)
      }
    },
    [ownerInput, connection],
  )

  const claimDeadline = vault ? vault.lastCheckin + vault.intervalSecs + vault.graceSecs : 0
  const secondsLeft = vault ? Math.max(0, claimDeadline - nowSec) : 0
  const isUnlocked = Boolean(vault && (nowSec > claimDeadline || vault.snapshotTaken))

  const connectedHeirIdx =
    vault && account
      ? vault.heirs.findIndex((h) => h.pubkey.toBase58() === account.address.toBase58())
      : -1
  const matchedHeir = connectedHeirIdx >= 0 && vault ? vault.heirs[connectedHeirIdx] : null

  const vaultSol = vault ? vault.lamports / LAMPORTS_PER_SOL : 0
  const myEstimatedSol =
    matchedHeir && vault
      ? ((vault.snapshotTaken ? vault.distributableLamports : vault.lamports) * matchedHeir.shareBps) /
        10000 /
        LAMPORTS_PER_SOL
      : 0

  async function handleClaim() {
    if (!account) {
      await signIn().catch(() => {})
      return
    }
    if (!vault) return
    setClaiming(true)
    setStatusMsg(null)
    try {
      const ix = ixClaimInheritance(vault.owner, account.address)
      const { transaction, latestBlockhash, minContextSlot } = await buildVersionedTx(
        connection,
        account.address,
        [ix],
      )
      const sig = await signAndSendTransactions(transaction, minContextSlot)
      await connection.confirmTransaction({ signature: sig, ...latestBlockhash }, 'confirmed')
      setStatusMsg({
        type: 'ok',
        text: 'Inheritance claimed on Solana Devnet!',
        tx: `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      })
      await lookupVault(vault.owner.toBase58())
    } catch (e) {
      setStatusMsg({ type: 'err', text: e instanceof Error ? e.message : 'Claim failed' })
    } finally {
      setClaiming(false)
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WalletHeaderBar subtitle="Heir Claim Mode" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Look Up a Protected Vault</Text>
          <Text style={styles.desc}>
            Heirs enter the owner&apos;s Solana address here. Once the check-in interval and grace
            period elapse, designated heirs can claim their share directly on-chain.
          </Text>

          <View style={styles.rowGap}>
            <TextInput
              value={ownerInput}
              onChangeText={setOwnerInput}
              placeholder="Vault Owner Solana address..."
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              style={[styles.input, { flex: 1 }]}
            />
            <Pressable onPress={() => lookupVault()} style={styles.lookupBtn}>
              <Text style={styles.lookupBtnText}>Check</Text>
            </Pressable>
          </View>

          {account && (
            <Pressable
              onPress={() => {
                const a = account.address.toBase58()
                setOwnerInput(a)
                lookupVault(a)
              }}
              style={styles.selfBtn}
            >
              <Text style={styles.selfBtnText}>Check My Connected Wallet Vault (Demo)</Text>
            </Pressable>
          )}
        </View>

        {loading && <ActivityIndicator color="#10B981" style={{ marginVertical: 16 }} />}

        {vault && (
          <View style={styles.vaultCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.vaultHeader}>Vault Status</Text>
              <View style={[styles.badge, isUnlocked ? styles.badgeRed : styles.badgeGreen]}>
                <Text style={[styles.badgeText, { color: isUnlocked ? '#FCA5A5' : '#34D399' }]}>
                  {isUnlocked ? 'UNLOCKED FOR HEIRS' : `LOCKED (${secondsLeft}s left)`}
                </Text>
              </View>
            </View>

            <View style={styles.statsGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Vault Balance</Text>
                <Text style={styles.statVal}>{vaultSol.toFixed(4)} SOL</Text>
                {solUsd > 0 && (
                  <Text style={styles.statSub}>≈ ${(vaultSol * solUsd).toFixed(2)} USD</Text>
                )}
              </View>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>Your Heir Share</Text>
                <Text style={styles.statVal}>
                  {matchedHeir ? `${matchedHeir.shareBps / 100}%` : 'Not Listed'}
                </Text>
                <Text style={styles.statSub}>
                  {matchedHeir ? `~${myEstimatedSol.toFixed(4)} SOL` : 'Connect heir wallet'}
                </Text>
              </View>
            </View>

            <Text style={styles.heirsTitle}>Designated Heirs ({vault.heirsCount})</Text>
            {vault.heirs.map((h, i) => (
              <View key={i} style={styles.heirRow}>
                <Text style={styles.heirAddr}>{ellipsify(h.pubkey.toBase58(), 6)}</Text>
                <Text style={styles.heirMeta}>
                  {h.shareBps / 100}% • {h.claimed ? 'Claimed ✓' : 'Unclaimed'}
                </Text>
              </View>
            ))}

            <Pressable
              onPress={handleClaim}
              disabled={claiming || !isUnlocked || !matchedHeir || matchedHeir.claimed}
              style={({ pressed }) => [
                styles.claimBtn,
                (!isUnlocked || !matchedHeir || matchedHeir.claimed) && styles.claimBtnDisabled,
                pressed && { opacity: 0.9 },
              ]}
            >
              {claiming ? (
                <ActivityIndicator color="#06090F" />
              ) : (
                <Text style={styles.claimBtnText}>
                  {!account
                    ? 'Connect Heir Wallet to Claim'
                    : !matchedHeir
                      ? 'Connected Wallet Is Not an Heir'
                      : matchedHeir.claimed
                        ? 'Already Claimed ✓'
                        : !isUnlocked
                          ? `Locked — Wait ${secondsLeft}s`
                          : 'Claim Inheritance On-Chain'}
                </Text>
              )}
            </Pressable>
          </View>
        )}

        {statusMsg && (
          <View style={[styles.banner, statusMsg.type === 'ok' ? styles.bannerOk : styles.bannerErr]}>
            <Text style={styles.bannerText}>{statusMsg.text}</Text>
            {statusMsg.tx && (
              <Pressable onPress={() => Linking.openURL(statusMsg.tx!)}>
                <Text style={styles.bannerLink}>View Claim Tx on Explorer ↗</Text>
              </Pressable>
            )}
          </View>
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
  sectionTitle: { color: '#F8FAFC', fontSize: 14, fontWeight: '800' },
  desc: { color: '#94A3B8', fontSize: 12, lineHeight: 18 },
  rowGap: { flexDirection: 'row', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: {
    backgroundColor: '#06090F',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 12,
  },
  lookupBtn: {
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  lookupBtnText: { color: '#06090F', fontSize: 12, fontWeight: '900' },
  selfBtn: { alignSelf: 'flex-start' },
  selfBtnText: { color: '#FBBF24', fontSize: 11, fontWeight: '700', textDecorationLine: 'underline' },
  vaultCard: {
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 18,
    padding: 16,
    gap: 12,
  },
  vaultHeader: { color: '#F8FAFC', fontSize: 15, fontWeight: '900' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  badgeGreen: { backgroundColor: 'rgba(16,185,129,0.15)' },
  badgeRed: { backgroundColor: 'rgba(239,68,68,0.18)' },
  badgeText: { fontSize: 10, fontWeight: '900' },
  statsGrid: { flexDirection: 'row', gap: 10 },
  statBox: {
    flex: 1,
    backgroundColor: '#06090F',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 12,
    padding: 12,
  },
  statLabel: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  statVal: { color: '#F8FAFC', fontSize: 17, fontWeight: '900', marginTop: 3 },
  statSub: { color: '#34D399', fontSize: 11, marginTop: 2 },
  heirsTitle: { color: '#CBD5E1', fontSize: 12, fontWeight: '800', marginTop: 4 },
  heirRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#06090F',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  heirAddr: { color: '#E2E8F0', fontSize: 12, fontFamily: 'SpaceMono' },
  heirMeta: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  claimBtn: {
    backgroundColor: '#10B981',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  claimBtnDisabled: { backgroundColor: '#1E293B' },
  claimBtnText: { color: '#06090F', fontSize: 14, fontWeight: '900' },
  banner: { borderRadius: 12, padding: 12, borderWidth: 1, gap: 4 },
  bannerOk: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.4)' },
  bannerErr: { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.4)' },
  bannerText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  bannerLink: { color: '#34D399', fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
})
