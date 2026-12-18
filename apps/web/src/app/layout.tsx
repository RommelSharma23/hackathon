import type { ReactNode } from 'react';
import { Schibsted_Grotesk } from 'next/font/google';
import './globals.css';

// One family, used at several weights. It came out of a newsroom, which suits a tool about proofs.
const grotesk = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-grotesk', display: 'swap' });

export const metadata = { title: 'Mail Data QA' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={grotesk.variable}>
      <body>{children}</body>
    </html>
  );
}
