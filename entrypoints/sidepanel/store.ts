import { create } from 'zustand'
import type { ConnectionStatus, ProviderSettings } from '../../lib/contracts'

const initialStatus: ConnectionStatus = {
  connected: false,
  debuggerAttached: false,
  mode: 'active-site',
  stage: 'idle',
  detail: 'Open a supported editor and connect the current tab.',
  supportedActions: []
}

type PanelState = {
  status: ConnectionStatus
  settings: ProviderSettings
  busy: boolean
  prompt: string
  error?: string
  setStatus(status: ConnectionStatus): void
  setSettings(settings: ProviderSettings): void
  setBusy(busy: boolean): void
  setPrompt(prompt: string): void
  setError(error?: string): void
}

export const usePanelStore = create<PanelState>(set => ({
  status: initialStatus,
  settings: { provider: 'groq', model: 'openai/gpt-oss-120b', hasApiKey: false, cursorVisible: false },
  busy: false,
  prompt: '',
  setStatus: status => set({ status }),
  setSettings: settings => set({ settings }),
  setBusy: busy => set({ busy }),
  setPrompt: prompt => set({ prompt }),
  setError: error => set({ error })
}))
