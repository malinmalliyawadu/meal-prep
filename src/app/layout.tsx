import '@fontsource-variable/mona-sans/wdth.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { asTheme, THEME_COOKIE } from '@/lib/theme';

export const metadata: Metadata = {
  title: { default: 'Meal prep', template: '%s | Meal prep' },
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: 'Meal prep', statusBarStyle: 'default' },
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = asTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en-NZ" data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
