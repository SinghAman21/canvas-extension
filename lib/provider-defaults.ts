import type { ProviderSettings } from './contracts'

export const DEFAULT_PROVIDER = 'groq' as const
export const DEFAULT_MODEL = 'openai/gpt-oss-120b'

export function effectiveSettings(stored?: Partial<ProviderSettings> & { apiKey?: string }) {
  const provider = stored?.provider ?? DEFAULT_PROVIDER
  return {
    provider,
    model: stored?.model || (provider === 'groq' ? DEFAULT_MODEL : ''),
    apiKey: stored?.apiKey,
    cursorVisible: stored?.cursorVisible ?? false
  }
}
