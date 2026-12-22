import { JoinInvite } from '../../src/components/join';

export const metadata = {
  title: 'Join a group in demOS',
  description: 'Open a demOS group invitation.',
  robots: { index: false, follow: false },
};

export default function JoinPage() {
  return (
    <div className="download-page">
      <h1 style={{ marginTop: 0 }}>Join a group in demOS</h1>
      <JoinInvite />
    </div>
  );
}
