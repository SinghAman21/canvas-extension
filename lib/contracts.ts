import * as v from 'valibot'
import type { DiagramPlanSummary } from './diagram-plan'

export const PROTOCOL_VERSION = 1 as const

export const editorIds = ['excalidraw', 'tldraw', 'drawio'] as const
export type EditorId = (typeof editorIds)[number]
export type RunStage =
  | 'idle'
  | 'reading-selection'
  | 'planning-layout'
  | 'drawing'
  | 'verifying'
  | 'complete'
  | 'partial'
  | 'paused'
  | 'stopped'
  | 'error'

export type ConnectionStatus = {
  connected: boolean
  debuggerAttached: boolean
  tabId?: number
  title?: string
  url?: string
  editorId?: EditorId
  mode: 'active-site'
  stage: RunStage
  detail: string
  runId?: string
  supportedActions: readonly string[]
  error?: string
  pendingPlan?: DiagramPlanSummary
}

export type ProviderSettings = {
  provider: 'openai' | 'anthropic' | 'google' | 'groq' | 'xai'
  model: string
  hasApiKey: boolean
  cursorVisible: boolean
}

export type EditorSkillStatus = {
  editorId: EditorId
  packagedVersion: string
  hasCustomSkill: boolean
  customSkillCharacters: number
}

const requestKind = v.picklist([
  'GET_STATE', 'CONNECT', 'DISCONNECT', 'RUN_FIXTURE', 'PLAN_PROMPT', 'APPLY_PLAN', 'DISCARD_PLAN', 'STOP',
  'GET_SETTINGS', 'SAVE_SETTINGS', 'FORGET_KEY', 'GET_EDITOR_SKILL', 'SAVE_EDITOR_SKILL', 'REMOVE_EDITOR_SKILL'
])

export const panelRequestSchema = v.object({
  protocolVersion: v.literal(PROTOCOL_VERSION),
  requestId: v.string(),
  target: v.literal('background'),
  kind: requestKind,
  payload: v.optional(v.unknown())
})

export type PanelRequest = v.InferOutput<typeof panelRequestSchema>

export type RuntimeResponse<T = unknown> =
  | { ok: true; requestId: string; value: T }
  | { ok: false; requestId: string; error: { code: string; message: string } }

export type BackgroundEvent = {
  protocolVersion: typeof PROTOCOL_VERSION
  target: 'panel'
  kind: 'STATE_CHANGED'
  payload: ConnectionStatus
}

export type Rect = { x: number; y: number; width: number; height: number }

export type ObservedContext = {
  editorId: EditorId
  url: string
  title: string
  canvas: Rect
  viewport: { width: number; height: number; devicePixelRatio: number }
  controls: Array<{ name: string; rect: Rect }>
  zoom?: number | null
  contextToken: string
}

export type CursorEvent = {
  type: 'move' | 'down' | 'up' | 'click' | 'typing' | 'verify'
  x: number
  y: number
  label?: string
}

export function makeRequest(kind: PanelRequest['kind'], payload?: unknown): PanelRequest {
  return {
    protocolVersion: PROTOCOL_VERSION,
    requestId: crypto.randomUUID(),
    target: 'background',
    kind,
    payload
  }
}
