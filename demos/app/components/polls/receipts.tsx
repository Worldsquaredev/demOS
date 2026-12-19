import { ReceiptText } from 'lucide-react';

/** Vote receipts (polls and elections). Proves a vote exists without revealing the voter. */
export function Receipts({ receipts, noun = 'vote', anonymous = false }: {
  receipts: string[];
  noun?: 'vote' | 'ballot';
  anonymous?: boolean;
}) {
  return (
    <div className="space-y-2 rounded-xl border bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <ReceiptText className="h-4 w-4" aria-hidden="true" /> Your {noun} receipt{receipts.length > 1 ? 's' : ''}
      </p>
      <p className="text-xs text-muted-foreground">
        {anonymous
          ? <>This is your anonymous ballot&apos;s record ID. It isn&apos;t linked to your account. Keep it
            private: together with this device it can show how you voted.</>
          : <>This is your {noun}&apos;s record ID. Checking it shows your {noun} was recorded, is counted, and where it sits in
            the community&apos;s signed log. If you change your {noun}, you get a new receipt and this one shows
            &ldquo;replaced&rdquo;. During the alpha, {noun}s are linked to your account: anyone holding the community&apos;s
            records can see how you voted.</>}
      </p>
      {receipts.map((r) => (
        <div key={r} className="flex items-center justify-between gap-3">
          <code className="break-all text-xs">{r}</code>
          <a
            href={`/api/votes/verify?receipt=${encodeURIComponent(r)}`}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 text-xs font-semibold text-link underline"
          >
            Verify
          </a>
        </div>
      ))}
    </div>
  );
}
