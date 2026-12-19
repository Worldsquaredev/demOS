import './globals.css';
import { SiteShell } from '../src/components/shell';
import { releaseData } from '../src/lib/releases';

// Applies the OS color scheme to the .dark token set before paint. The
// header toggle (src/components/site-nav.tsx) overrides this in memory for
// the visit only — the theme choice is not persisted.
const THEME_BOOT =
  "try{if(matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.classList.add('dark')}}catch(e){}";

const TITLE = 'demOS: turn shared dreams into shared decisions';
const DESCRIPTION =
  'Explore how demOS helps groups make decisions together and download the Windows and Android beta. No account required to browse this site.';

export const metadata = {
  metadataBase: new URL('https://demos.us.com'),
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'demOS',
    url: '/',
    title: TITLE,
    description: DESCRIPTION,
    images: [
      {
        url: '/og-image-square.png',
        width: 1200,
        height: 1200,
        alt: 'demOS: Turn shared dreams into shared decisions',
        type: 'image/png',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/og-image-square.png'],
  },
  icons: { apple: '/apple-touch-icon.png' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Fonts are served from /fonts (globals.css): no third-party requests. */}
        <link rel="preload" href="/fonts/inter-400.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/jakarta-800.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        {/* Marks an owner-review build that shows a draft release; deploy-check refuses it. */}
        {releaseData().preview && <meta name="demos-preview-drafts" content="not for deployment" />}
      </head>
      <body>
        <SiteShell wording={releaseData().wording}>{children}</SiteShell>
      </body>
    </html>
  );
}
