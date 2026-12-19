'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ds/callout';

const KEY = 'demos.nameNoticeAck';

/** 0.1.6 one-time notice (5h): the name chosen before nicknames existed is
 *  visible to everyone in the member's communities. Keep it or change it.
 *  Install-local flag — shown once per install. */
export function NameNotice() {
  const { data: session, status } = useSession();
  const [show, setShow] = useState(false);
  const name = session?.user?.name ?? '';
  useEffect(() => {
    try { setShow(!window.localStorage.getItem(KEY)); } catch { /* storage blocked */ }
  }, []);
  if (status !== 'authenticated' || !name || !show) return null;
  const keep = () => {
    try { window.localStorage.setItem(KEY, 'true'); } catch { /* ignore */ }
    setShow(false);
  };
  return (
    <Callout tone="info" title={`Your name "${name}" is visible to everyone in your communities`}>
      <p>Keep it as your nickname, or change it.</p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" onClick={keep}>Keep</Button>
        <Button size="sm" variant="outline" asChild onClick={keep}>
          <Link href="/profile">Change</Link>
        </Button>
      </div>
    </Callout>
  );
}
