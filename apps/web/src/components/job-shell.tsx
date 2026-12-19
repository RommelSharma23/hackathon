import Link from 'next/link';
import type { ReactNode } from 'react';
import { currentStepIndex, JOB_STEPS } from '@/lib/format';
import { AppHeader } from './app-header';

export type StepKey = (typeof JOB_STEPS)[number][0];

/**
 * Every job page sits in this shell: the job's ticket (name, client, where it is) above a
 * numbered milestone bar across the top, and the page below it at full width.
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
      <div className="page space-y-8">
        <nav className="milestones" aria-label="Job progress">
          <div className="ticket">
            <p className="ticket-name">{props.name}</p>
            <p className="ticket-meta">
              {props.clientName ? `${props.clientName}, ` : ''}
              {props.status.replace('_', ' ')}
            </p>
          </div>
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
                  <span className="step-label">{label}</span>
                </Link>
              </li>
            ))}
          </ol>
        </nav>
        <main className="min-w-0 space-y-6">{props.children}</main>
      </div>
    </>
  );
}
