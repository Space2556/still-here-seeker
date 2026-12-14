import { Alert, Platform } from 'react-native'
import { formatError } from '@/utils/format-error'

/** Surface a failed wallet or RPC action to the user instead of leaving it in the console. */
export function showError(title: string, error: unknown) {
  const msg = `${title}: ${formatError(error)}`
  if (Platform.OS === 'web') {
    console.warn(msg)
    return
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Snackbar = require('react-native-snackbar').default
    if (Snackbar?.show) {
      Snackbar.show({ duration: Snackbar.LENGTH_LONG ?? -2, text: msg })
      return
    }
  } catch {
    // fallback to native Alert
  }
  Alert.alert(title, formatError(error))
}
