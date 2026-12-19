export function money(currency: string, n: number): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

/** Colour class for a 0-100 health score. */
export function scoreClass(n: number): string {
  return n >= 90 ? 'text-[var(--green)]' : n >= 70 ? 'text-[var(--yellow-ink)]' : 'text-[var(--magenta)]';
}

/** Which tag colour a job status gets. */
export function statusTone(status: string): 'ok' | 'blocker' | 'info' | 'warning' {
  if (status === 'released' || status === 'closed') return 'ok';
  if (status === 'held' || status === 'rejected') return 'blocker';
  if (['awaiting_approval', 'previewing', 'releasing'].includes(status)) return 'info';
  return 'warning';
}

export const JOB_STEPS = [
  ['summary', 'Summary'],
  ['resolve', 'Resolve'],
  ['decide', 'Decide'],
  ['approve', 'Approve'],
  ['preview', 'Preview'],
  ['release', 'Release'],
  ['close', 'Close-out'],
] as const;

/** Index into JOB_STEPS of the step a job in this status is waiting at (7 = everything done). */
export function currentStepIndex(status: string): number {
  switch (status) {
    case 'uploaded':
    case 'checking':
      return 0;
    case 'summary':
    case 'resolving':
    case 'rechecking':
      return 1;
    case 'deciding':
      return 2;
    case 'awaiting_approval':
      return 3;
    case 'previewing':
      return 4;
    case 'releasing':
      return 5;
    case 'released':
    case 'held':
    case 'rejected':
      return 6;
    case 'closed':
      return 7;
    default:
      return 0;
  }
}

/** The page a job should be opened on, given where it is in the flow. */
export function nextStepPath(jobId: string, status: string): string {
  const base = `/jobs/${jobId}`;
  switch (status) {
    case 'awaiting_approval':
      return `${base}/approve`;
    case 'previewing':
      return `${base}/preview`;
    case 'releasing':
    case 'released':
      return `${base}/release`;
    case 'closed':
      return `${base}/close`;
    case 'held':
    case 'rejected':
      return `${base}/decide`;
    case 'summary':
      return `${base}/summary`;
    default:
      return `${base}/resolve`;
  }
}

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
