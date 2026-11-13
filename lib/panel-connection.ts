// Ports can disconnect when an idle MV3 worker sleeps. A transport interruption
// does not prove that the editor tab disconnected. Reopen the port and resync state.
export function maintainPanelConnection(options: {
  open(): chrome.runtime.Port
  sync(): Promise<void>
  onError(error: unknown): void
}) {
  let disposed = false
  let port: chrome.runtime.Port | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  const clearHeartbeat = () => { if (heartbeat) clearInterval(heartbeat); heartbeat = undefined }
  const connect = () => {
    if (disposed) return
    try {
      const current = options.open()
      port = current
      const reconnect = () => {
        if (disposed || port !== current) return
        // Read lastError to avoid Chrome's unchecked-runtime-error diagnostic.
        void chrome.runtime.lastError
        port = undefined
        clearHeartbeat()
        retry = setTimeout(connect, 500)
      }
      current.onDisconnect.addListener(reconnect)
      heartbeat = setInterval(() => {
        try { current.postMessage({ kind: 'HEARTBEAT' }) } catch { reconnect() }
      }, 20_000)
      void options.sync().catch(error => { if (!disposed) options.onError(error) })
    } catch (error) {
      if (!disposed) {
        options.onError(error)
        retry = setTimeout(connect, 1000)
      }
    }
  }
  connect()
  return () => {
    disposed = true
    clearHeartbeat()
    if (retry) clearTimeout(retry)
    port?.disconnect()
    port = undefined
  }
}
