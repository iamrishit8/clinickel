export type ErrorCode =
  | 'bad_request'
  | 'validation_failed'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'unavailable'
  | 'internal';

export interface FieldIssue {
  /** Dot-separated location in the input, empty for the whole input. */
  path: string;
  message: string;
}

/** Body of every failed API response. */
export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    issues?: FieldIssue[];
  };
}
