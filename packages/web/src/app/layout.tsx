import { APP_NAME } from '@socra/shared';
import '@/styles/globals.css';
import type { Metadata } from 'next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AuthProvider from '@/contexts/AuthContext';
import ThemeProvider from '@/contexts/ThemeContext';

export const metadata: Metadata = {
  title: APP_NAME,
  description: 'Next-generation decentralized application platform',
  icons: {
    icon: '/logo-color.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <ThemeProvider>
            <Header />
            <main>{children}</main>
            <Footer />
          </ThemeProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
