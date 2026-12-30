export type ServerMode = 'cloud' | 'hub';

export interface CheckResult {
  name: string;
  status: 'ok' | 'failed';
}

export interface LivenessReport {
  status: 'ok';
  mode: ServerMode;
  version: string;
}

export interface ReadinessReport {
  status: 'ok' | 'failed';
  mode: ServerMode;
  version: string;
  /** Only the checks that ran. A dependency that is not listed was not checked. */
  checks: CheckResult[];
}
