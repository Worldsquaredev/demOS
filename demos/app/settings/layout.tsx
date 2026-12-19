import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Settings - demOS',
  description: 'Manage your account settings',
};

// The former sidebar linked to Security, Notifications, Billing and Keys
// pages that don't exist; settings now live on one page.
export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 lg:py-8">{children}</div>;
}
