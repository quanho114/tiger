export interface ClientRequestOptions {
  /** Public reads can skip attaching the browser's stored session. */
  auth?: 'session' | 'none'
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
  idempotencyKey?: string
  timeoutMs?: number
  signal?: AbortSignal
}

export class ApiError extends Error {
  public readonly code: string
  public readonly status: number
  public readonly requestId: string
  public readonly fieldErrors?: Record<string, string[]>
  public readonly retryAfterSeconds?: number

  constructor(
    code: string,
    message: string,
    status: number,
    requestId: string,
    fieldErrors?: Record<string, string[]>,
    retryAfterSeconds?: number
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.requestId = requestId
    this.fieldErrors = fieldErrors
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export class NetworkError extends Error {
  constructor(message = 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng.') {
    super(message)
    this.name = 'NetworkError'
  }
}

export class TimeoutError extends Error {
  constructor(message = 'Yêu cầu vượt quá thời gian chờ (timeout). Vui lòng thử lại.') {
    super(message)
    this.name = 'TimeoutError'
  }
}
