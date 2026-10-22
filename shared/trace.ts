import type { Diagnostic } from './types.ts';

/** A JSON-safe snapshot of a runtime value, produced inside the sandbox. */
export type Snap =
  | null | boolean | number | string
  | Snap[]
  | { $: 'undefined' | 'ref' | '…' | 'symbol' | 'Infinity' | '-Infinity' | 'NaN' }
  | { $: 'fn'; name: string }
  | { $: 'bigint'; v: string }
  | { $: 'more'; n?: number }
  | { $: 'Map'; entries: [Snap, Snap][] }
  | { $: 'Set'; items: Snap[] }
  | { $: 'obj'; cls?: string; f: Record<string, Snap> };

export type TraceEvent =
  | { k: 'step'; line: number; depth: number; vars: Record<string, Snap> }
  | { k: 'call'; name: string; line: number; depth: number; vars: Record<string, Snap> }
  | { k: 'ret'; line: number; depth: number; value: Snap; vars: Record<string, Snap>; implicit?: boolean };

export interface TraceResult {
  ok: boolean;
  /** 'passed' | 'failed' | 'error' | 'timeout' | 'ran', or a run status when the trace could not be produced */
  status: string;
  events: TraceEvent[];
  truncated: boolean;
  diagnostics: Diagnostic[];
  message?: string;
  actual?: unknown;
  expected?: unknown;
  error?: string;
  stdout?: string;
  isolation: string;
}
