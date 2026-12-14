import { Alert, Platform } from 'react-native'
import { formatError } from '@/utils/format-error'

/** Surface a failed wallet or RPC action to the user instead of leaving it in the console. */
export function showError(title: string, error: unknown) {
  const detail = formatError(error)
  if (Platform.OS === 'web') {
    console.warn(`${title}: ${detail}`)
    return
  }
  Alert.alert(title, detail)
}
