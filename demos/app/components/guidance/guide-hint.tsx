'use client';

import { useEffect, useState } from 'react';
import { Lightbulb, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { dismissTip, isTipHidden, neverShowTip, resetTips } from '@/lib/guidance';
import { cn } from '@/lib/utils';

/** A calm, dismissible tip. Never blocks the page; never repeats once declined. */
export function GuideHint({
  id,
  title,
  children,
  className,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => setVisible(!isTipHidden(id)), [id]);
  if (!visible) return null;

  return (
    <aside aria-label="Tip" className={cn('rounded-2xl border border-info/25 bg-info/8 p-4', className)}>
      <div className="flex gap-3">
        <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-info" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
          <div className="mt-1 text-sm text-muted-foreground">{children}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                dismissTip(id);
                setVisible(false);
              }}
            >
              Got it
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                neverShowTip(id);
                setVisible(false);
              }}
            >
              Don’t show again
            </Button>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function ResetTipsButton() {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="outline"
        onClick={() => {
          resetTips();
          setDone(true);
        }}
      >
        <RotateCcw aria-hidden="true" /> Show tips again
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {done ? 'Tips will appear again where they help.' : ''}
      </span>
    </div>
  );
}
