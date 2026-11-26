import type { Metadata } from 'next';
import { IBM_Plex_Sans_Thai } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// Self-hosted at build time by next/font (design-tokens.md: Thai + Latin, 400/500/600, swap).
const plexSansThai = IBM_Plex_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-plex-sans-thai',
});

export const metadata: Metadata = {
  title: 'Barber Booking',
  description: 'ระบบจองคิวร้านตัดผมและร้านเสริมสวย',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th" className={plexSansThai.variable}>
      <body>{children}</body>
    </html>
  );
}
