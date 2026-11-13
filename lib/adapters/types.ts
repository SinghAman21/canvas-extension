import type { EditorId, ObservedContext } from '../contracts'
import type { PositionedDiagramPlan } from '../diagram-plan'
import type { CdpInputDriver } from '../input-driver'

export type FixtureReceipt = {
  verified: 'ui-observation' | 'partial' | 'verified'
  limitations?: string[]
  changed: boolean
  operations: readonly string[]
  undo: 'multiple-steps'
}

export type AdapterDependencies = {
  driver: CdpInputDriver
  observe(): Promise<ObservedContext>
  setStage(stage: 'reading-selection' | 'planning-layout' | 'drawing' | 'verifying', detail: string): void
}

export interface DrawingAdapter {
  readonly id: EditorId
  readonly capabilities: {
    operations: readonly string[]
    shapeKinds: readonly string[]
    selection: 'observed'
    readback: 'ui'
  }
  attach(): Promise<ObservedContext>
  runConnectionFixture(signal: AbortSignal): Promise<FixtureReceipt>
  applyDiagramPlan?(plan: PositionedDiagramPlan, signal: AbortSignal): Promise<FixtureReceipt>
  dispose(): Promise<void>
}

export type DrawingAdapterFactory = (deps: AdapterDependencies) => DrawingAdapter
