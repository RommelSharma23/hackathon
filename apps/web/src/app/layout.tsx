import type { ReactNode } from 'react';
import { Public_Sans } from 'next/font/google';
import './globals.css';

// One family, used at several weights.
const sans = Public_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata = { title: 'MailPilot' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body>{children}</body>
    </html>
  );
}
