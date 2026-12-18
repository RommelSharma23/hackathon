import Link from 'next/link';
import type { ReactNode } from 'react';
import { currentStepIndex, JOB_STEPS } from '@/lib/format';
import { AppHeader } from './app-header';

export type StepKey = (typeof JOB_STEPS)[number][0];

/**
 * Every job page sits in this shell: a left rail that works as the job's ticket (name,
 * client, where it is) with the seven steps as a numbered tracker, and the page beside it.
 * The numbers are real: a job moves through these steps in order.
 */
export async function JobShell(props: {
  jobId: string;
  name: string;
  clientName?: string | null;
  status: string;
  current: StepKey;
  children: ReactNode;
}) {
  const now = currentStepIndex(props.status);
  return (
    <>
      <AppHeader />
      <div className="page shell">
        <aside className="rail" aria-label="Job progress">
          <p className="ticket-name">{props.name}</p>
          <p className="ticket-meta">
            {props.clientName ? `${props.clientName}, ` : ''}
            {props.status.replace('_', ' ')}
          </p>
          <ol className="steps">
            {JOB_STEPS.map(([key, label], i) => (
              <li
                key={key}
                className="step"
                data-state={i < now ? 'done' : i === now ? 'now' : 'todo'}
                aria-current={key === props.current ? 'page' : undefined}
              >
                <Link href={`/jobs/${props.jobId}/${key}`}>
                  <span className="step-n">{i < now ? '✓' : i + 1}</span>
                  {label}
                </Link>
              </li>
            ))}
          </ol>
        </aside>
        <main className="min-w-0 space-y-6">{props.children}</main>
      </div>
    </>
  );
}
