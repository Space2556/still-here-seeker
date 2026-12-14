import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export async function ensureNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') return false
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('still-here-pulse', {
        name: 'Proof of Life Heartbeat',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180, 120, 180],
        lightColor: '#10B981',
      })
    }
    const existing = await Notifications.getPermissionsAsync()
    if (existing.status === 'granted') return true
    const req = await Notifications.requestPermissionsAsync()
    return req.status === 'granted'
  } catch {
    return false
  }
}

export async function schedulePulseReminder(delaySeconds: number, bodyText: string): Promise<string | null> {
  if (Platform.OS === 'web') return null
  try {
    const ok = await ensureNotificationPermissions()
    if (!ok) return null
    await Notifications.cancelAllScheduledNotificationsAsync()
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Still Here? Tap to keep your vault locked',
        body: bodyText,
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: Math.max(3, Math.round(delaySeconds)),
        repeats: false,
      },
    })
    return id
  } catch {
    return null
  }
}
