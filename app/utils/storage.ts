import AsyncStorage from '@react-native-async-storage/async-storage'
import { HeirCurrency } from '@/utils/api'

const HEIR_LABELS_KEY = 'still_here_heir_labels_v1'
const LAST_OWNER_KEY = 'still_here_last_owner_v1'
const PREFERRED_CURRENCY_KEY = 'still_here_currency_v1'

export async function loadHeirLabels(): Promise<Record<string, string>> {
  try {
    const raw = await AsyncStorage.getItem(HEIR_LABELS_KEY)
    return raw ? (JSON.parse(raw) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export async function saveHeirLabels(labels: Record<string, string>): Promise<void> {
  try {
    await AsyncStorage.setItem(HEIR_LABELS_KEY, JSON.stringify(labels))
  } catch {
    // ignore storage errors
  }
}

export async function saveLastOwnerAddress(addr: string): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_OWNER_KEY, addr)
  } catch {
    // ignore
  }
}

export async function loadLastOwnerAddress(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(LAST_OWNER_KEY)) || ''
  } catch {
    return ''
  }
}

export async function savePreferredCurrency(currency: HeirCurrency): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFERRED_CURRENCY_KEY, currency)
  } catch {
    // ignore
  }
}

export async function loadPreferredCurrency(): Promise<HeirCurrency> {
  try {
    const c = await AsyncStorage.getItem(PREFERRED_CURRENCY_KEY)
    return (c as HeirCurrency) || 'usd'
  } catch {
    return 'usd'
  }
}
