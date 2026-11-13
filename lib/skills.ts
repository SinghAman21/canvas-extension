import baseSkill from '../skills/base.md?raw'
import drawioSkill from '../skills/drawio.md?raw'
import excalidrawSkill from '../skills/excalidraw.md?raw'
import tldrawSkill from '../skills/tldraw.md?raw'
import type { EditorId } from './contracts'

export type EditorSkill = {
  editorId: EditorId
  packaged: string
  custom: string | null
}

const packagedSkills: Record<EditorId, string> = {
  excalidraw: excalidrawSkill,
  tldraw: tldrawSkill,
  drawio: drawioSkill
}

export function getPackagedSkill(editorId: EditorId) {
  return packagedSkills[editorId]
}

export function buildPlannerInstruction(editorId: EditorId, customSkill?: string | null) {
  const custom = customSkill?.trim()
  return [
    'You are Canvasmith\'s diagram planner.',
    baseSkill.trim(),
    getPackagedSkill(editorId).trim(),
    custom ? `# User-imported ${editorId} skill\n\n${custom}` : ''
  ].filter(Boolean).join('\n\n')
}

export function packagedInstructionLayers(editorId?: EditorId) {
  return [baseSkill, ...(editorId ? [getPackagedSkill(editorId)] : [])].map(text => ({
    title: (text.split('\n')[0] ?? 'Packaged skill').replace(/^#\s*/, ''),
    content: text.trim()
  }))
}
