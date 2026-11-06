export type CanvasmithErrorCode =
  | 'unsupported_page'
  | 'not_attached'
  | 'stale_context'
  | 'target_lost'
  | 'verification_failed'
  | 'debugger_detached'
  | 'run_in_progress'
  | 'cancelled'
  | 'provider_not_configured'
  | 'provider_request_failed'
  | 'invalid_plan'
  | 'unsupported_editor_action'
  | 'plan_not_found'

export class CanvasmithError extends Error {
  constructor(readonly code: CanvasmithErrorCode, message: string) {
    super(message)
    this.name = 'CanvasmithError'
  }
}
