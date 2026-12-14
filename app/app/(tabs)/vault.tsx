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
import Clipboard from '@react-native-clipboard/clipboard'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { WalletHeaderBar } from '@/components/WalletHeaderBar'
import { useAuth } from '@/components/auth/auth-provider'
import {
  buildVersionedTx,
  DecodedVault,
  fetchVaultForOwner,
  ixCloseVault,
  ixDeposit,
  ixInitializeVault,
  ixUpdateVault,
  ixWithdraw,
} from '@/utils/still-here-program'
import { loadHeirLabels, saveHeirLabels, saveLastOwnerAddress } from '@/utils/storage'

interface HeirDraft {
  label: string
  address: string
  pct: string
}

const PRESETS = [
  { id: 'demo90', label: '⚡ 90s Judge Demo', interval: 60, grace: 30, desc: '60s check-in + 30s grace' },
  { id: '30d', label: '30 Days', interval: 30 * 86400, grace: 7 * 86400, desc: '30d + 7d grace' },
  { id: '90d', label: '90 Days', interval: 90 * 86400, grace: 14 * 86400, desc: '90d + 14d grace' },
  { id: '180d', label: '180 Days', interval: 180 * 86400, grace: 30 * 86400, desc: '180d + 30d grace' },
]

export default function VaultScreen() {
  const { account, connection, signAndSendTransactions } = useMobileWallet()
  const { signIn } = useAuth()

  const [vault, setVault] = useState<DecodedVault | null>(null)
  const [walletBal, setWalletBal] = useState<number>(0)
  const [presetId, setPresetId] = useState<string>('demo90')
  const [heirs, setHeirs] = useState<HeirDraft[]>([
    { label: 'Spouse / Partner', address: '', pct: '100' },
  ])
  const [depositSol, setDepositSol] = useState('0.1')
  const [extraAmountSol, setExtraAmountSol] = useState('0.05')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string; tx?: string } | null>(null)

  const refresh = useCallback(async () => {
    if (!account) {
      setVault(null)
      return
    }
    try {
      const [v, bal, labels] = await Promise.all([
        fetchVaultForOwner(connection, account.address),
        connection.getBalance(account.address, 'confirmed'),
        loadHeirLabels(),
      ])
      setWalletBal(bal / LAMPORTS_PER_SOL)
      setVault(v)
      if (v) {
        await saveLastOwnerAddress(account.address.toBase58())
        setHeirs(
          v.heirs.map((h, i) => ({
            label: labels[h.pubkey.toBase58()] || `Heir ${i + 1}`,
            address: h.pubkey.toBase58(),
            pct: String(Math.round(h.shareBps / 100)),
          })),
        )
      }
    } catch {
      // ignore
    }
  }, [account, connection])

  useEffect(() => {
    refresh()
  }, [refresh])

  function addHeir() {
    if (heirs.length >= 5) return
    setHeirs((prev) => [...prev, { label: `Heir ${prev.length + 1}`, address: '', pct: '0' }])
  }

  function removeHeir(idx: number) {
    if (heirs.length <= 1) return
    setHeirs((prev) => prev.filter((_, i) => i !== idx))
  }

  function updateHeir(idx: number, patch: Partial<HeirDraft>) {
    setHeirs((prev) => prev.map((h, i) => (i === idx ? { ...h, ...patch } : h)))
  }

  function validateHeirs(): Array<{ pubkey: PublicKey; shareBps: number; label: string }> {
    let totalPct = 0
    const parsed = heirs.map((h, i) => {
      const addr = h.address.trim()
      if (!addr) throw new Error(`Heir #${i + 1} needs a Solana wallet address.`)
      const pubkey = new PublicKey(addr)
      const pctNum = Number(h.pct)
      if (!Number.isFinite(pctNum) || pctNum <= 0) {
        throw new Error(`Heir #${i + 1} share % must be greater than 0.`)
      }
      totalPct += pctNum
      return { pubkey, shareBps: Math.round(pctNum * 100), label: h.label.trim() || `Heir ${i + 1}` }
    })
    if (Math.round(totalPct) !== 100) {
      throw new Error(`Heir shares currently total ${totalPct}%. They must sum to 100%.`)
    }
    return parsed
  }

  async function handleSaveOrInit() {
    if (!account) {
      await signIn().catch(() => {})
      return
    }
    setBusy(true)
    setMsg(null)
    try {
      const parsedHeirs = validateHeirs()
      const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0]

      const labelsMap: Record<string, string> = {}
      for (const h of parsedHeirs) labelsMap[h.pubkey.toBase58()] = h.label
      await saveHeirLabels(labelsMap)
      await saveLastOwnerAddress(account.address.toBase58())

      const ix = vault
        ? ixUpdateVault({
            owner: account.address,
            intervalSecs: preset.interval,
            graceSecs: preset.grace,
            heirs: parsedHeirs,
          })
        : ixInitializeVault({
            owner: account.address,
            intervalSecs: preset.interval,
            graceSecs: preset.grace,
            heirs: parsedHeirs,
            initialDepositLamports: Math.round(Math.max(0, Number(depositSol) || 0) * LAMPORTS_PER_SOL),
          })

      const { transaction, latestBlockhash, minContextSlot } = await buildVersionedTx(
        connection,
        account.address,
        [ix],
      )
      const sig = await signAndSendTransactions(transaction, minContextSlot)
      await connection.confirmTransaction({ signature: sig, ...latestBlockhash }, 'confirmed')

      setMsg({
        type: 'ok',
        text: vault ? 'Vault heirs & timer updated on-chain!' : 'Inheritance Vault created on Solana Devnet!',
        tx: `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      })
      await refresh()
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Transaction failed' })
    } finally {
      setBusy(false)
    }
  }

  async function handleVaultAction(kind: 'deposit' | 'withdraw' | 'close') {
    if (!account || !vault) return
    setBusy(true)
    setMsg(null)
    try {
      const lamports = Math.round(Math.max(0.001, Number(extraAmountSol) || 0) * LAMPORTS_PER_SOL)
      const ix =
        kind === 'deposit'
          ? ixDeposit(account.address, lamports)
          : kind === 'withdraw'
            ? ixWithdraw(account.address, lamports)
            : ixCloseVault(account.address)
      const { transaction, latestBlockhash, minContextSlot } = await buildVersionedTx(
        connection,
        account.address,
        [ix],
      )
      const sig = await signAndSendTransactions(transaction, minContextSlot)
      await connection.confirmTransaction({ signature: sig, ...latestBlockhash }, 'confirmed')
      setMsg({
        type: 'ok',
        text:
          kind === 'deposit'
            ? `Deposited ${extraAmountSol} SOL into Vault!`
            : kind === 'withdraw'
              ? `Withdrew ${extraAmountSol} SOL back to wallet!`
              : 'Vault closed & SOL refunded to owner.',
        tx: `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      })
      await refresh()
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Action failed' })
    } finally {
      setBusy(false)
    }
  }

  function openDevnetFaucet() {
    if (account) {
      Clipboard.setString(account.address.toBase58())
    }
    Linking.openURL('https://faucet.solana.com/')
    setMsg({
      type: 'ok',
      text: account
        ? 'Your Devnet address was copied — paste it at faucet.solana.com for free test SOL.'
        : 'Opened faucet.solana.com — paste your Devnet wallet address there.',
    })
  }

  const vaultSol = vault ? vault.lamports / LAMPORTS_PER_SOL : 0

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <WalletHeaderBar subtitle="Vault & Named Heirs" />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Wallet Balance + Faucet Bar */}
        <View style={styles.topCard}>
          <View>
            <Text style={styles.label}>Wallet Balance (Devnet)</Text>
            <Text style={styles.bal}>{account ? `${walletBal.toFixed(4)} SOL` : 'Not Connected'}</Text>
          </View>
          <Pressable onPress={openDevnetFaucet} style={styles.faucetBtn}>
            <Text style={styles.faucetText}>Get Devnet SOL ↗</Text>
          </Pressable>
        </View>

        {/* Heartbeat Timer Presets */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>1. Choose Proof-of-Life Timer</Text>
          <View style={styles.presetGrid}>
            {PRESETS.map((p) => {
              const active = presetId === p.id
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setPresetId(p.id)}
                  style={[styles.presetChip, active && styles.presetChipActive]}
                >
                  <Text style={[styles.presetTitle, active && styles.presetTitleActive]}>
                    {p.label}
                  </Text>
                  <Text style={styles.presetDesc}>{p.desc}</Text>
                </Pressable>
              )
            })}
          </View>
        </View>

        {/* Heirs Configuration */}
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>2. Named Heirs (Up to 5)</Text>
            {heirs.length < 5 && (
              <Pressable onPress={addHeir} style={styles.smallBtn}>
                <Text style={styles.smallBtnText}>+ Add Heir</Text>
              </Pressable>
            )}
          </View>

          {heirs.map((h, idx) => (
            <View key={idx} style={styles.heirBox}>
              <View style={styles.rowBetween}>
                <TextInput
                  value={h.label}
                  onChangeText={(t) => updateHeir(idx, { label: t })}
                  placeholder="Heir name (saved locally)"
                  placeholderTextColor="#64748B"
                  style={[styles.input, { flex: 1, marginRight: 8 }]}
                />
                <TextInput
                  value={h.pct}
                  onChangeText={(t) => updateHeir(idx, { pct: t })}
                  keyboardType="numeric"
                  placeholder="%"
                  placeholderTextColor="#64748B"
                  style={[styles.input, { width: 64, textAlign: 'center' }]}
                />
                {heirs.length > 1 && (
                  <Pressable onPress={() => removeHeir(idx)} style={styles.removeBtn}>
                    <Text style={styles.removeText}>✕</Text>
                  </Pressable>
                )}
              </View>

              <TextInput
                value={h.address}
                onChangeText={(t) => updateHeir(idx, { address: t })}
                placeholder="Heir Solana public key..."
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                style={[styles.input, styles.monoInput]}
              />

              {account && idx === 0 && (
                <Pressable
                  onPress={() => updateHeir(idx, { address: account.address.toBase58(), label: 'Self (Demo Test Heir)' })}
                  style={styles.selfFillBtn}
                >
                  <Text style={styles.selfFillText}>Use My Own Address (1-Wallet Judge Demo)</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>

        {/* Initial Deposit + Create / Update */}
        {!vault && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>3. Initial SOL Protection Deposit</Text>
            <TextInput
              value={depositSol}
              onChangeText={setDepositSol}
              keyboardType="decimal-pad"
              placeholder="0.1"
              placeholderTextColor="#64748B"
              style={styles.input}
            />
          </View>
        )}

        {msg && (
          <View style={[styles.banner, msg.type === 'ok' ? styles.bannerOk : styles.bannerErr]}>
            <Text style={styles.bannerText}>{msg.text}</Text>
            {msg.tx && (
              <Pressable onPress={() => Linking.openURL(msg.tx!)}>
                <Text style={styles.bannerLink}>Solana Explorer Receipt ↗</Text>
              </Pressable>
            )}
          </View>
        )}

        <Pressable
          onPress={handleSaveOrInit}
          disabled={busy}
          style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.9 }]}
        >
          {busy ? (
            <ActivityIndicator color="#06090F" />
          ) : (
            <Text style={styles.primaryText}>
              {!account
                ? 'Connect Wallet to Create Vault'
                : vault
                  ? 'Update Vault Heirs & Timer'
                  : 'Create Inheritance Vault On-Chain'}
            </Text>
          )}
        </Pressable>

        {/* Existing Vault Fund Controls */}
        {vault && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Manage Active Vault ({vaultSol.toFixed(4)} SOL)</Text>
            <TextInput
              value={extraAmountSol}
              onChangeText={setExtraAmountSol}
              keyboardType="decimal-pad"
              placeholder="SOL amount"
              placeholderTextColor="#64748B"
              style={styles.input}
            />
            <View style={styles.rowGap}>
              <Pressable
                onPress={() => handleVaultAction('deposit')}
                disabled={busy}
                style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
              >
                <Text style={styles.actionDarkText}>+ Deposit</Text>
              </Pressable>
              <Pressable
                onPress={() => handleVaultAction('withdraw')}
                disabled={busy}
                style={[styles.actionBtn, { backgroundColor: '#1E293B' }]}
              >
                <Text style={styles.actionLightText}>Withdraw</Text>
              </Pressable>
              <Pressable
                onPress={() => handleVaultAction('close')}
                disabled={busy}
                style={[styles.actionBtn, { backgroundColor: 'rgba(239,68,68,0.2)', borderWidth: 1, borderColor: '#EF4444' }]}
              >
                <Text style={{ color: '#FCA5A5', fontWeight: '800', fontSize: 12 }}>Close</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#06090F' },
  scroll: { padding: 16, gap: 14, paddingBottom: 32 },
  topCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 16,
    padding: 14,
  },
  label: { color: '#94A3B8', fontSize: 11, fontWeight: '700' },
  bal: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', marginTop: 2 },
  faucetBtn: {
    backgroundColor: 'rgba(16,185,129,0.14)',
    borderWidth: 1,
    borderColor: '#10B981',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  faucetText: { color: '#34D399', fontSize: 12, fontWeight: '800' },
  card: {
    backgroundColor: '#0B1220',
    borderWidth: 1,
    borderColor: '#162032',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { color: '#F8FAFC', fontSize: 14, fontWeight: '800' },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetChip: {
    width: '48%',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#06090F',
    padding: 10,
  },
  presetChipActive: { borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.12)' },
  presetTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '800' },
  presetTitleActive: { color: '#34D399' },
  presetDesc: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', gap: 8 },
  smallBtn: { backgroundColor: '#1E293B', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  smallBtnText: { color: '#34D399', fontSize: 12, fontWeight: '800' },
  heirBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#06090F',
    padding: 10,
    gap: 8,
  },
  input: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  monoInput: { fontFamily: 'SpaceMono', fontSize: 11 },
  removeBtn: { marginLeft: 8, padding: 8 },
  removeText: { color: '#EF4444', fontWeight: '900', fontSize: 14 },
  selfFillBtn: { alignSelf: 'flex-start' },
  selfFillText: { color: '#FBBF24', fontSize: 11, fontWeight: '700', textDecorationLine: 'underline' },
  primaryBtn: {
    backgroundColor: '#10B981',
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryText: { color: '#06090F', fontSize: 14, fontWeight: '900' },
  actionBtn: { flex: 1, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  actionDarkText: { color: '#06090F', fontWeight: '900', fontSize: 12 },
  actionLightText: { color: '#F8FAFC', fontWeight: '800', fontSize: 12 },
  banner: { borderRadius: 12, padding: 12, borderWidth: 1, gap: 4 },
  bannerOk: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.4)' },
  bannerErr: { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.4)' },
  bannerText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600' },
  bannerLink: { color: '#34D399', fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
})
