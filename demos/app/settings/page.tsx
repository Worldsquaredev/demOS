import { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/ds/page-header';
import { AboutSection, AccountSection, AppearanceSection, BackgroundSection, PeerContactSection, PrivacySection, NotificationsSection, RealNameSection, SupportNetworkSection } from '@/components/settings/settings-sections';
import { BackupSection, DevicesSection, ThisDeviceSection } from '@/components/settings/device-sections';
import { ShareSection } from '@/components/settings/share-section';
import { CollapsedByDefault, Section, SettingsGroup } from '@/components/settings/section';

export const metadata: Metadata = {
  title: 'Settings — demOS',
  description: 'Your account, devices, notifications, network and your data',
};

const linkClass = 'block rounded-lg py-1.5 font-medium text-link underline-offset-4 hover:underline focus-ring';

// The agreed order, the same on the phone (owner, 2026-12-21): Account,
// Devices, Backup, Notifications, Appearance, Privacy, Network (with
// Support the network and Updates & sharing inside), Help, About demOS.
// Only working settings appear here.
export default function SettingsPage() {
  return (
    <CollapsedByDefault><div className="space-y-5">
      <PageHeader title="Settings" />
      <SettingsGroup id="settings-account" title="Account">
        <AccountSection />
        <RealNameSection />
      </SettingsGroup>
      <SettingsGroup id="settings-devices" title="Devices">
        <ThisDeviceSection />
        <DevicesSection />
      </SettingsGroup>
      <BackupSection />
      <NotificationsSection />
      <AppearanceSection />
      <SettingsGroup id="settings-privacy" title="Privacy">
        <PrivacySection />
        <PeerContactSection />
      </SettingsGroup>
      <SettingsGroup id="settings-network" title="Network">
        <Section id="network-status" title="Connection">
          <Link href="/node" className={linkClass}>Network status and details</Link>
        </Section>
        <BackgroundSection />
        <SupportNetworkSection />
        <ShareSection />
      </SettingsGroup>
      <Section id="settings-help" title="Help">
        <nav aria-label="Help">
          <Link href="/help" className={linkClass}>Help &amp; tips</Link>
          <Link href="/help#help-problem" className={linkClass}>Report a problem</Link>
          <Link href="/charter" className={linkClass}>The Charter</Link>
          <Link href="/moderation" className={linkClass}>Moderation ledger</Link>
        </nav>
      </Section>
      <AboutSection />
    </div></CollapsedByDefault>
  );
}
