import Link from 'next/link';

const STEPS = [
  ['summary', 'Summary'],
  ['resolve', 'Resolve'],
  ['decide', 'Decide'],
  ['approve', 'Approve'],
  ['preview', 'Preview'],
  ['release', 'Release'],
] as const;

export function JobNav({ jobId, current, status }: { jobId: string; current: (typeof STEPS)[number][0]; status: string }) {
  return (
    <nav className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm">
      <Link href="/dashboard" className="mr-3 text-blue-700 underline">← Dashboard</Link>
      {STEPS.map(([key, label], i) => (
        <span key={key} className="flex items-center gap-1">
          {i > 0 && <span className="text-slate-300">›</span>}
          <Link
            href={`/jobs/${jobId}/${key}`}
            className={`rounded px-2 py-0.5 ${key === current ? 'bg-slate-800 text-white' : 'text-blue-700 hover:bg-slate-100'}`}
          >
            {label}
          </Link>
        </span>
      ))}
      <span className="ml-3 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">status: {status}</span>
    </nav>
  );
}
