export type CanvasmithErrorCode =
  | 'unsupported_page'
  | 'not_attached'
  | 'stale_context'
  | 'target_lost'
  | 'verification_failed'
  | 'debugger_detached'
  | 'run_in_progress'
  | 'cancelled'

export class CanvasmithError extends Error {
  constructor(readonly code: CanvasmithErrorCode, message: string) {
    super(message)
    this.name = 'CanvasmithError'
  }
}
