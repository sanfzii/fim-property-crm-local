import type { Metadata, Viewport } from 'next';
import './globals.css';

const appUrl = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000');
  } catch {
    return undefined;
  }
})();

export const metadata: Metadata = {
  metadataBase: appUrl,
  title: {
    default: 'FIM-Property CRM',
    template: '%s | FIM-Property CRM',
  },
  description:
    'Aplikasi CRM internal untuk mengelola prospek, katalog properti, transaksi, pembayaran, dan KPR PT FIM-Property.',
  applicationName: 'FIM-Property CRM',
  category: 'business',
  creator: 'PT FIM-Property',
  publisher: 'PT FIM-Property',
  referrer: 'strict-origin-when-cross-origin',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
      noarchive: true,
    },
  },
  icons: {
    icon: '/fim-logo.png',
    apple: '/fim-logo.png',
  },
  openGraph: {
    title: 'FIM-Property CRM',
    description:
      'Aplikasi CRM internal untuk mengelola prospek dan transaksi penjualan properti PT FIM-Property.',
    siteName: 'FIM-Property CRM',
    locale: 'id_ID',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'light',
  themeColor: '#14532D',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className="h-full">
      <body className="flex min-h-full flex-col bg-[#F8FAFC] font-sans text-[#0F172A] antialiased">
        {children}
      </body>
    </html>
  );
}

