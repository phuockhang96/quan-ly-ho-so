// Electron IPC preserves the Error message but not custom error properties.
export const MST_RECORD_RETRY = 'MST_RECORD_RETRY: '
export const MAX_CONSECUTIVE_MST_RETRIES = 2
export function isMstRecordRetry(message: string): boolean {
  return message.includes(MST_RECORD_RETRY)
}
export function mstRetryMessage(message: string): string {
  return message.replace(MST_RECORD_RETRY, '')
}
