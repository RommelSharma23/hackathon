'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/dashboard', 'Dashboard'],
  ['/inbox', 'Inbox'],
  ['/exceptions', 'Exceptions'],
  ['/flow-design', 'Flow design'],
] as const;

export function TopNav({ isAdmin = false }: { isAdmin?: boolean }) {
  const path = usePathname();
  const links = isAdmin ? [...LINKS, ['/users', 'Users'] as const] : LINKS;
  return (
    <nav className="topnav" aria-label="Main">
      {links.map(([href, label]) => {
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
