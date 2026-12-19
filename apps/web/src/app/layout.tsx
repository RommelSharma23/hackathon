import type { ReactNode } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { LoadingOverlay } from '@/components/loading-overlay';
import './globals.css';

// Geist, the typeface Vercel uses: Sans for the interface, Mono for ids, codes and file names.
const sans = Geist({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' });

export const metadata = { title: 'MailPilot' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        {children}
        <LoadingOverlay />
      </body>
    </html>
  );
}
