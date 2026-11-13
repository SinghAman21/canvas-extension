import type { ProviderSettings } from './contracts'

export const DEFAULT_PROVIDER = 'groq' as const
export const DEFAULT_MODEL = 'openai/gpt-oss-120b'

// Opt-in local development credential. Vite embeds this in the local bundle;
// .env.local and build output must never be distributed with a personal key.
export const developmentGroqKey = import.meta.env?.VITE_GROQ_API_KEY?.trim() || undefined

export function effectiveSettings(stored?: Partial<ProviderSettings> & { apiKey?: string }) {
  const provider = stored?.provider ?? DEFAULT_PROVIDER
  return {
    provider,
    model: stored?.model || (provider === 'groq' ? DEFAULT_MODEL : ''),
    // An explicitly saved (even empty) credential suppresses the development key.
    apiKey: stored?.apiKey ?? (provider === 'groq' ? developmentGroqKey : undefined),
    cursorVisible: stored?.cursorVisible ?? true
  }
}
