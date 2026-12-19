'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/dashboard', 'Dashboard'],
  ['/inbox', 'Inbox'],
  ['/exceptions', 'Exceptions'],
  ['/flow-design', 'Template Configuration'],
] as const;

export function TopNav() {
  const path = usePathname();
  return (
    <nav className="topnav" aria-label="Main">
      {LINKS.map(([href, label]) => {
        // A job page belongs to the dashboard for navigation purposes.
        const active = path === href || path.startsWith(href + '/') || (href === '/dashboard' && path.startsWith('/jobs/'));
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
