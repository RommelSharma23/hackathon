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
  // Preview, release and close-out share one page, in that order.
  ['release', 'Release'],
] as const;

/** Index into JOB_STEPS of the step a job in this status is waiting at (5 = everything done). */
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
    case 'releasing':
    case 'released':
    case 'held':
    case 'rejected':
      return 4;
    case 'closed':
      return 5;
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
    case 'releasing':
    case 'released':
    case 'closed':
      return `${base}/release`;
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

/** The person-shaped next step for a job, grouped the way the Dashboard's "Needs you" panel counts them. */
export type NextBucket = 'resolve' | 'decide' | 'approve' | 'release' | 'close';
export const NEXT_BUCKETS: { key: NextBucket; label: string; hint: string }[] = [
  { key: 'resolve', label: 'Resolve', hint: 'flagged rows to fix or waive' },
  { key: 'decide', label: 'Decide', hint: 'choose what to release' },
  { key: 'approve', label: 'Approve', hint: 'a decision waiting for sign-off' },
  { key: 'release', label: 'Preview & release', hint: 'approved, ready to go out' },
  { key: 'close', label: 'Close out', hint: 'released, held or rejected' },
];

export function nextAction(jobId: string, status: string): { bucket: NextBucket | null; label: string; href: string } {
  const base = `/jobs/${jobId}`;
  switch (status) {
    case 'uploaded':
    case 'checking':
      return { bucket: null, label: 'Checking…', href: `${base}/summary` };
    case 'summary':
    case 'resolving':
    case 'rechecking':
      return { bucket: 'resolve', label: 'Resolve', href: status === 'summary' ? `${base}/summary` : `${base}/resolve` };
    case 'deciding':
      return { bucket: 'decide', label: 'Decide', href: `${base}/decide` };
    case 'awaiting_approval':
      return { bucket: 'approve', label: 'Approve', href: `${base}/approve` };
    case 'previewing':
      return { bucket: 'release', label: 'Preview', href: `${base}/release#preview` };
    case 'releasing':
      return { bucket: 'release', label: 'Release', href: `${base}/release#release` };
    case 'released':
    case 'held':
    case 'rejected':
      return { bucket: 'close', label: 'Close out', href: `${base}/release#close` };
    default:
      return { bucket: null, label: 'View', href: nextStepPath(jobId, status) };
  }
}
