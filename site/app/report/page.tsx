import { ReportForm } from '../../src/components/report';

export default function ReportPage() {
  return (
    <>
      <h1 style={{ marginTop: 0 }}>Report a problem</h1>
      <p className="muted">
        Something broken or wrong on this site? Build a diagnostic bundle you can hand to the team.
        You choose what it includes and preview it before anything leaves this page.
      </p>
      <ReportForm />
    </>
  );
}
