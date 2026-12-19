import { Metadata } from 'next';
import { PageHeader } from '@/components/ds/page-header';
import { AboutSection, AccountSection, AppearanceSection, BackgroundSection, GuidanceSection, PeerContactSection, PrivacySection, NotificationsSection, RealNameSection, RendezvousSection, SupportNetworkSection } from '@/components/settings/settings-sections';
import { BackupSection, DevicesSection, ThisDeviceSection } from '@/components/settings/device-sections';
import { ShareSection } from '@/components/settings/share-section';

export const metadata: Metadata = {
  title: 'Settings — demOS',
  description: 'Appearance, account, tips, and your data',
};

// Only working settings appear here. Legacy PGP controls were also removed:
// they used mock cryptography and server-held private keys.
export default function SettingsPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" />
      <AppearanceSection />
      <BackgroundSection />
      <SupportNetworkSection />
      <PeerContactSection />
      <RendezvousSection />
      <NotificationsSection />
      <AccountSection />
      <RealNameSection />
      <ThisDeviceSection />
      <DevicesSection />
      <BackupSection />
      <ShareSection />
      <GuidanceSection />
      <PrivacySection />
      <AboutSection />
    </div>
  );
}
