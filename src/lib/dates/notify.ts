// System notification permission for reminders (SPEC-DATES web, CONTRACT
// §4): asked only when the user first sets a reminder, never at launch.
// Tiny and dependency-free: the card detail and the agenda import it.

/** Whether the browser can show notifications at all. */
export function notifySupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** Asks for permission if it was never asked (a user gesture must be on
 *  the stack). Returns the resulting permission. */
export async function askNotifyOnFirstReminder(): Promise<NotificationPermission | 'unsupported'> {
  if (!notifySupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}
