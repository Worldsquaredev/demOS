import { WalletCards } from 'lucide-react';
import { Callout } from '@/components/ds/callout';

export default function TestWalletAuthPage() {
  return (
    <main id="main-content" className="page-shell py-8">
      <Callout
        icon={WalletCards}
        title="Wallet authentication test unavailable"
        tone="warning"
      >
        This internal prototype depended on an incomplete WalletConnect integration and is not a supported sign-in
        method.
      </Callout>
    </main>
  );
}
