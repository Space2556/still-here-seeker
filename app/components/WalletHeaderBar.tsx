import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useAuth } from '@/components/auth/auth-provider'
import { ellipsify } from '@/utils/ellipsify'
import { showError } from '@/utils/show-error'

export function WalletHeaderBar({ subtitle }: { subtitle: string }) {
  const { account } = useMobileWallet()
  const { signIn, signOut, isWalletConnected } = useAuth()
  const [busy, setBusy] = useState(false)

  async function handlePress() {
    if (busy) return
    setBusy(true)
    try {
      if (isWalletConnected) {
        await signOut()
      } else {
        await signIn()
      }
    } catch (err) {
      showError('Mobile Wallet Adapter', err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.bar}>
      <View style={styles.left}>
        <View style={styles.dot} />
        <View>
          <Text style={styles.title}>STILL HERE.</Text>
          <Text style={styles.sub}>{subtitle}</Text>
        </View>
      </View>

      <Pressable
        onPress={handlePress}
        style={({ pressed }) => [
          styles.walletBtn,
          isWalletConnected ? styles.walletConnected : styles.walletConnectCta,
          pressed && { opacity: 0.8 },
        ]}
      >
        <Text style={isWalletConnected ? styles.walletTextConnected : styles.walletTextCta}>
          {busy
            ? 'Opening...'
            : isWalletConnected && account
              ? `${ellipsify(account.address.toBase58(), 4)} • Devnet`
              : 'Connect Wallet'}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#162032',
    backgroundColor: '#06090F',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  sub: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
  },
  walletBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  walletConnectCta: {
    backgroundColor: '#10B981',
  },
  walletConnected: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  walletTextCta: {
    color: '#06090F',
    fontSize: 12,
    fontWeight: '800',
  },
  walletTextConnected: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
  },
})
