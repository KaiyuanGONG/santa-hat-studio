import type { Metadata, Viewport } from 'next';
import './globals.css';
import AdminDoor from '@/components/AdminDoor';
import DisplayFont from '@/components/DisplayFont';
import { LocaleProvider } from '@/components/I18n';
import { ToastProvider } from '@/components/Toast';
import { homeTags, metaLocale, siteOrigin } from '@/lib/linkPreview';
import { requestLocale } from '@/lib/locale';
import { OLD_BROWSER_SCRIPT } from './oldBrowser';

/** The default tags of every page that sets none (no og:url: that belongs to each page), with the default preview image. */
export async function generateMetadata(): Promise<Metadata> {
  const [locale, origin] = await Promise.all([metaLocale(), siteOrigin()]);
  return { ...(origin ? { metadataBase: new URL(origin) } : {}), ...homeTags(locale, origin, false) };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#2F9A94',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await requestLocale();
  return (
    <html lang={locale}>
      <head>
        {/* A fixed string of our own: no request data goes into it. */}
        <script dangerouslySetInnerHTML={{ __html: OLD_BROWSER_SCRIPT }} />
      </head>
      <body>
        <DisplayFont />
        <LocaleProvider locale={locale}>
          <ToastProvider>{children}<AdminDoor /></ToastProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
