import { createContext, type PropsWithChildren, use, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { AppConfig } from '@/constants/app-config'
import { useMutation } from '@tanstack/react-query'

export interface AuthState {
  isAuthenticated: boolean
  isWalletConnected: boolean
  isGuestMode: boolean
  isLoading: boolean
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  enterExploreMode: () => void
}

const Context = createContext<AuthState>({} as AuthState)

export function useAuth() {
  const value = use(Context)
  if (!value) {
    throw new Error('useAuth must be wrapped in a <AuthProvider />')
  }
  return value
}

export function AuthProvider({ children }: PropsWithChildren) {
  const { accounts, connect, signIn, disconnect } = useMobileWallet()
  const [isGuestMode, setIsGuestMode] = useState(Platform.OS === 'web')

  const connectMutation = useMutation({
    mutationFn: async () => {
      try {
        await connect()
      } catch {
        await signIn({ uri: AppConfig.uri })
      }
      setIsGuestMode(false)
    },
  })

  const isWalletConnected = (accounts?.length ?? 0) > 0

  const value: AuthState = useMemo(
    () => ({
      signIn: async () => {
        await connectMutation.mutateAsync()
      },
      signOut: async () => {
        setIsGuestMode(false)
        if ((accounts?.length ?? 0) > 0) {
          await disconnect()
        }
      },
      enterExploreMode: () => setIsGuestMode(true),
      isWalletConnected,
      isGuestMode,
      isAuthenticated: isWalletConnected || isGuestMode,
      isLoading: connectMutation.isPending,
    }),
    [accounts, disconnect, connectMutation, isWalletConnected, isGuestMode],
  )

  return <Context value={value}>{children}</Context>
}
