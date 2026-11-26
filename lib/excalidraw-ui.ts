import { visualStyle, type VisualStyle } from './visual-semantics'
import { DIAGRAM_STYLE, measureLabel, type LabelMeasurement } from './diagram-style'
import { CanvasmithError } from './errors'

const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms))
async function fontLoad(font: string, text: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      document.fonts.load(font, text),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new CanvasmithError('verification_failed', 'Editor font loading timed out. Wait for fonts to load and create a new plan.')), 15_000) })
    ])
  } finally { if (timer) clearTimeout(timer) }
}
async function until<T>(read: () => T | undefined, description: string): Promise<T> {
  for (let i = 0; i < 50; i++) { const result = read(); if (result !== undefined) return result; await wait() }
  throw new CanvasmithError('verification_failed', `Excalidraw control unavailable or not confirmed: ${description}. No verified style claim was made.`)
}
function visible(element: Element | null): element is HTMLElement {
  return element instanceof HTMLElement && element.getBoundingClientRect().width > 0
}
export function readEditorZoom(): number | null {
  const label = document.querySelector('[data-testid="zoom-menu-trigger"]')?.textContent?.trim()
  if (!label || !/^\d+(?:[.,]\d+)?%$/.test(label)) return null
  const value = Number(label.replace('%', '').replace(',', '.')) / 100
  return value > 0 && Number.isFinite(value) ? value : null
}
export async function normalizeEditorZoom() {
  if (readEditorZoom() === 1) return
  const button = document.querySelector<HTMLElement>('[data-testid="zoom-menu-trigger"]')
  if (!visible(button)) throw new CanvasmithError('verification_failed', 'Cannot read/reset editor zoom. Show the Excalidraw zoom controls and create the plan again.')
  button.click()
  const reset = await until(() => document.querySelector<HTMLElement>('[data-testid="zoom-menu-resetZoom"]') ?? undefined, 'Reset zoom')
  reset.click()
  await until(() => readEditorZoom() === 1 ? true : undefined, '100% zoom')
}
export async function measureEditorLabels(nodes: Array<{ id: string; label: string; role?:string }>, title?:string, sections?:Array<{id:string;title:string}>): Promise<Record<string, LabelMeasurement>> {
  const text = [...nodes.map(n => n.label),title??'',...(sections??[]).map(s=>s.title)].join('\n')
  const font = `${DIAGRAM_STYLE.fontSize}px ${DIAGRAM_STYLE.fontFamily}`
  if (!(await fontLoad(font, text)).length) throw new CanvasmithError('verification_failed', 'Excalidraw hand-drawn font is unavailable. Wait for editor fonts to load and retry.')
  if (/[^\u0000-\u024f]/u.test(text)) await fontLoad(`${DIAGRAM_STYLE.fontSize}px Xiaolai`, text)
  const context = document.createElement('canvas').getContext('2d')
  if (!context) throw new CanvasmithError('verification_failed', 'Text measurement is unavailable in this editor.')
  context.font = `${DIAGRAM_STYLE.fontSize}px ${DIAGRAM_STYLE.fontStack}`
  const result=Object.fromEntries(nodes.map(n => [n.id, measureLabel(n.label, text => context.measureText(text).width,{freeText:n.role==='annotation'})]))
  for(const section of sections??[])result[`@section:${section.id}`]=measureLabel(section.title,text=>context.measureText(text).width,{freeText:true})
  if(title){await fontLoad(`28px ${DIAGRAM_STYLE.fontFamily}`,title);context.font=`28px ${DIAGRAM_STYLE.fontStack}`;result['@title']=measureLabel(title,text=>context.measureText(text).width,{fontSize:28,freeText:true,maxTextWidth:Math.max(160,innerWidth-330)})}
  return result
}
function panel() {
  const root = document.querySelector('section.selected-shape-actions')
  if (!root) throw new CanvasmithError('verification_failed', 'Excalidraw style controls are hidden. Show the style panel and retry.')
  return root
}
async function select(selector: string) {
  const element = await until(() => { const e = [...document.querySelectorAll<HTMLElement>(selector)].find(e => visible(e instanceof HTMLInputElement ? e.closest('label') : e)) ?? null; return e && visible(e instanceof HTMLInputElement ? e.closest('label') : e) ? e : undefined }, selector)
  // Radios are visually hidden; the visible label is their intended click target.
  if (element instanceof HTMLInputElement) element.closest('label')!.click()
  else element.click()
  await until(() => element instanceof HTMLInputElement ? element.checked ? true : undefined : element.classList.contains('active') ? true : undefined, selector)
}
async function arrowhead(side: 'start' | 'end', name: string) {
  const trigger = document.querySelector<HTMLButtonElement>(`button[aria-label="arrowhead_${side}"]`)
  if (!trigger) throw new CanvasmithError('verification_failed', 'Arrowhead control is unavailable.')
  trigger.click()
  const option = await until(() => {
    const e = document.querySelector<HTMLElement>(`[role="dialog"][aria-label="arrowhead_${side}"] button[aria-label="${name}"]`)
    return visible(e) ? e : undefined
  }, `${side} arrowhead`)
  option.click()
  // Reopen the public picker to read back the selected option.
  if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
  await until(() => document.querySelector(`[role="dialog"][aria-label="arrowhead_${side}"] button[aria-label="${name}"].active`) ? true : undefined, `${side} arrowhead ${name}`)
  if (trigger.getAttribute('aria-expanded') === 'true') trigger.click()
  await wait()
}

/** Operates only the visible editor controls. No editor globals or React internals. */
export async function configureEditorStyle(tool: 'rectangle' | 'text' | 'arrow' | 'line', name:VisualStyle='normal') {
  await until(() => document.querySelector(`[data-testid="toolbar-${tool}"][aria-pressed="true"]`) ? true : undefined, `${tool} tool`)
  const style=visualStyle(name)
  if (panel().querySelector('.compact-shape-actions')) return configureCompactStyle(tool,name)
  compactOpacityTrigger = undefined
  await setColor('elementStroke',style.stroke)
  if (tool === 'text') {
    await select('[data-testid="font-family-hand-drawn"]')
    await select(`[data-testid="fontSize-${style.font}"]`)
    await select(`[data-testid="${style.align==='left'?'align-left':'align-horizontal-center'}"]`)
  } else {
    await select(`[data-testid="strokeWidth-${style.width}"]`)
    await select(`label[title="${style.line}"] input[name="strokeStyle"]`)
    await select(`label[title="${style.rough}"] input[name="sloppiness"]`)
    if (tool === 'rectangle') {
      await setColor('elementBackground',style.background)
      if(style.background!=='transparent'&&document.querySelector('input[name="fill"]'))await select('label[title="Hachure"] input[name="fill"]')
      await select(`label[title="${style.edges}"] input[name="edges"]`)
    } else if(tool==='arrow') {
      // Sharp multi-point arrows preserve the obstacle-avoiding routed vertices.
      await select('[data-testid="sharp-arrow"]')
      await arrowhead('start', 'None'); await arrowhead('end', 'Arrow')
    } else if(document.querySelector('input[name="edges"]'))await select(`label[title="${style.edges}"] input[name="edges"]`)
  }
  const opacity = panel().querySelector<HTMLInputElement>('[data-testid="opacity"]')
  if (!opacity) throw new CanvasmithError('verification_failed', 'Opacity control is unavailable.')
  const r = opacity.getBoundingClientRect()
  return { opacity: Number(opacity.value), opacityPoint: { x: r.right - 2, y: r.top + r.height / 2 } }
}
export function finishEditorStyle() {
  const opacity = document.querySelector<HTMLInputElement>('[data-testid="opacity"]')
  if (opacity?.value !== '100') throw new CanvasmithError('verification_failed', 'Could not confirm 100% opacity.')
  if (compactOpacityTrigger?.getAttribute('aria-expanded') === 'true') compactOpacityTrigger.click()
  compactOpacityTrigger = undefined
  document.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true })
}
export function checkEditorLabel(expected?: string, fontSize:number=20) {
  const active = document.activeElement
  if (!(active instanceof HTMLTextAreaElement) || !active.matches('.excalidraw-wysiwyg') || !active.closest('.excalidraw')) return false
  const style = getComputedStyle(active)
  // At the normalized zoom this is both scene and displayed font size.
  return readEditorZoom() === 1 && parseFloat(style.fontSize) === fontSize &&
    style.fontFamily.includes(DIAGRAM_STYLE.fontFamily) && active.getBoundingClientRect().width > 0 &&
    (expected === undefined || active.value === expected)
}

let compactOpacityTrigger: HTMLElement | undefined
function compactButton(title: string) {
  const button = panel().querySelector<HTMLElement>(`button[title="${title}"]`)
  if (!visible(button)) throw new CanvasmithError('verification_failed', `Compact style control unavailable: ${title}.`)
  return button
}
async function openPopup(button: HTMLElement) {
  if (button.getAttribute('aria-expanded') !== 'true' && button.getAttribute('aria-pressed') !== 'true') button.click()
  await wait()
}
async function closePopup(button: HTMLElement) {
  if (button.getAttribute('aria-expanded') === 'true' || button.getAttribute('aria-pressed') === 'true') button.click()
  await wait()
}
async function compactColor(kind: 'elementStroke' | 'elementBackground', color: 'black' | 'gray' | 'blue' | 'transparent') {
  const trigger = panel().querySelector<HTMLElement>(`button[data-openpopup="${kind}"],button[aria-label="${kind==='elementStroke'?'Stroke':'Background'}"]`)
  if (!visible(trigger)) throw new CanvasmithError('verification_failed', 'Compact color control is unavailable.')
  await openPopup(trigger)
  await select(`[data-testid="color-${color}"]`)
  await closePopup(trigger)
}
async function configureCompactStyle(tool: 'rectangle' | 'text' | 'arrow' | 'line',name:VisualStyle) {
  const style=visualStyle(name)
  await compactColor('elementStroke',style.stroke)
  if (tool === 'text') {
    const font = compactButton('Show font picker')
    await openPopup(font)
    const choice = await until(() => document.querySelector<HTMLElement>('button[title="Excalifont"][value="5"]') ?? undefined,'Excalifont font')
    choice.click(); await wait(); await openPopup(font)
    await until(() => document.querySelector('button[title="Excalifont"].dropdown-menu-item--selected') ? true : undefined,'Excalifont selected')
    await closePopup(font)
    const align = compactButton('Text align'); await openPopup(align)
    await select(`[data-testid="fontSize-${style.font}"]`);await select(`[data-testid="${style.align==='left'?'align-left':'align-horizontal-center'}"]`)
    await closePopup(align)
  } else if (tool === 'rectangle') await compactColor('elementBackground',style.background)
  else if(tool==='arrow') {
    const arrow = compactButton('Arrow type');await openPopup(arrow)
    await select('[data-testid="sharp-arrow"]');await arrowhead('start','None');await arrowhead('end','Arrow')
    await closePopup(arrow)
  }
  const stroke = compactButton('Stroke');await openPopup(stroke)
  if (tool !== 'text') {
    await select(`[data-testid="strokeWidth-${style.width}"]`)
    await select(`label[title="${style.line}"] input[name="strokeStyle"]`)
    await select(`label[title="${style.rough}"] input[name="sloppiness"]`)
    if (tool === 'rectangle'||tool==='line') await select(`label[title="${style.edges}"] input[name="edges"]`)
  }
  compactOpacityTrigger = stroke
  const opacity = document.querySelector<HTMLInputElement>('[role="dialog"] [data-testid="opacity"]')
  if (!opacity) throw new CanvasmithError('verification_failed','Compact opacity control is unavailable.')
  const r = opacity.getBoundingClientRect()
  return { opacity:Number(opacity.value),opacityPoint:{x:r.right-2,y:r.top+r.height/2} }
}

async function setColor(kind:'elementStroke'|'elementBackground',color:'black'|'gray'|'blue'|'transparent') {
 const hex=kind==='elementBackground'?(color==='blue'?'#a5d8ff':'transparent'):({black:'#1e1e1e',gray:'#343a40',blue:'#1971c2',transparent:'transparent'}[color])
 const selector=`[data-testid="color-top-pick-${hex}"]`
 if([...document.querySelectorAll(selector)].some(visible))await select(selector)
 else await compactColor(kind,color)
}
