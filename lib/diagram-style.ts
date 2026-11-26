/** Sizes in this module are CSS pixels at the normalized 100% editor view. */
export const DIAGRAM_STYLE = {
  version: 'semantic-v2', fontSize: 20, fontFamily: 'Excalifont',
  fontStack: 'Excalifont, Xiaolai, sans-serif', lineHeight: 1.25,
  paddingX: 16, paddingY: 12, minWidth: 96, minHeight: 60, maxTextWidth: 288
} as const

export type LabelMeasurement = {
  originalText: string; displayText: string; textWidth: number; textHeight: number
  width: number; height: number
}
export type TextMeasurer = (text: string) => number

export function sceneLengthToCss(value: number, zoom: number) {
  if (!Number.isFinite(zoom) || zoom <= 0) throw new Error('A known positive editor zoom is required.')
  return value * zoom
}
export function cssLengthToScene(value: number, zoom: number) { return value / sceneLengthToCss(1, zoom) }
export function cssLengthToDevice(value: number, devicePixelRatio: number) { return value * devicePixelRatio }

export function measureLabel(originalText: string, measure: TextMeasurer, options: {fontSize?:number;maxTextWidth?:number;freeText?:boolean} = {}): LabelMeasurement {
  const lines: string[] = []
  for (const paragraph of originalText.split('\n')) {
    let line = ''
    // Keep whitespace and original text intact. Only introduce display line breaks.
    for (const token of paragraph.match(/\S+\s*|\s+/gu) ?? ['']) {
      const candidate = line + token
      if (line.trim() && measure(candidate.trimEnd()) > (options.maxTextWidth??DIAGRAM_STYLE.maxTextWidth)) {
        lines.push(line.trimEnd()); line = token.trimStart()
      } else line = candidate
    }
    lines.push(line.trimEnd())
  }
  const textWidth = Math.ceil(Math.max(0, ...lines.map(measure)))
  const textHeight = lines.length * (options.fontSize??DIAGRAM_STYLE.fontSize) * DIAGRAM_STYLE.lineHeight
  return { originalText, displayText: lines.join('\n'), textWidth, textHeight,
    width: options.freeText?textWidth:Math.max(DIAGRAM_STYLE.minWidth, textWidth + 2 * DIAGRAM_STYLE.paddingX),
    height: options.freeText?textHeight:Math.max(DIAGRAM_STYLE.minHeight, textHeight + 2 * DIAGRAM_STYLE.paddingY) }
}
