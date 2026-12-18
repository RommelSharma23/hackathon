export function money(currency: string, n: number): string {
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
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
    case 'held':
    case 'rejected':
      return `${base}/decide`;
    case 'summary':
      return `${base}/summary`;
    default:
      return `${base}/resolve`;
  }
}
