import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { useAuth } from '@/components/auth/auth-provider'
import { showError } from '@/utils/show-error'

export default function SignIn() {
  const { signIn, enterExploreMode } = useAuth()
  const [isSigningIn, setIsSigningIn] = useState(false)

  async function handleConnect() {
    if (isSigningIn) return
    setIsSigningIn(true)
    try {
      await signIn()
      router.replace('/(tabs)/pulse')
    } catch (error) {
      showError('Could not connect Mobile Wallet', error)
    } finally {
      setIsSigningIn(false)
    }
  }

  function handleExplore() {
    enterExploreMode()
    router.replace('/(tabs)/pulse')
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.center}>
        <View style={styles.pulseBadge}>
          <MaterialCommunityIcons name="heart-pulse" size={56} color="#10B981" />
        </View>
        <Text style={styles.brand}>STILL HERE.</Text>
        <Text style={styles.tagline}>Your crypto shouldn&apos;t die with you.</Text>
        <Text style={styles.desc}>
          11–20% of Bitcoin is lost forever because holders never set up a simple handoff. Turn your
          phone into a passive proof-of-life heartbeat for your family on Solana.
        </Text>

        <View style={styles.pills}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>On-Chain Vault (Devnet)</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillText}>CoinGecko Liquidity Audit</Text>
          </View>
          <View style={styles.pill}>
            <Text style={styles.pillText}>MWA & Seed Vault</Text>
          </View>
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable
          onPress={handleConnect}
          disabled={isSigningIn}
          style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.88 }]}
        >
          <Text style={styles.primaryText}>
            {isSigningIn ? 'Opening Wallet...' : 'Connect Mobile Wallet (MWA)'}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleExplore}
          style={({ pressed }) => [styles.secondaryBtn, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.secondaryText}>Explore App & Legacy Audit First →</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#06090F',
    padding: 24,
    justifyContent: 'space-between',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pulseBadge: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 2,
    borderColor: 'rgba(16, 185, 129, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  brand: {
    color: '#F8FAFC',
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  tagline: {
    color: '#34D399',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 6,
  },
  desc: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginTop: 14,
    maxWidth: 330,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 22,
  },
  pill: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pillText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
  },
  actions: {
    gap: 12,
    marginBottom: 8,
  },
  primaryBtn: {
    backgroundColor: '#10B981',
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryText: {
    color: '#06090F',
    fontSize: 15,
    fontWeight: '900',
  },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#1E293B',
    backgroundColor: '#0B1220',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
})
