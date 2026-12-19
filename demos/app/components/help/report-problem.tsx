'use client';

import { useMemo, useState } from 'react';
import { Bug, Copy, Download, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/use-toast';
import { getLogTail, installReportLogCapture } from './report-log';

/**
 * Help: "Report a problem". The user previews a diagnostic bundle, then
 * downloads or copies it to email to the beta team. Nothing is sent automatically.
 */

// Capture starts when the help page's client bundle loads, not when the
// dialog opens — errors that happened earlier in the session are the point.
installReportLogCapture();

const REPORT_EMAIL = 'demos.beta.team@gmail.com';
const REPORT_MAILTO = `mailto:${REPORT_EMAIL}?subject=demOS%20beta%20problem%20report`;

const MAX_SCREENSHOT_BYTES = 1_500_000;

interface SysInfo {
  app: string;
  collectedAt: string;
  page: string;
  userAgent: string;
  platform: string;
  language: string;
  deviceStatus?: unknown;
  nodeStatus?: unknown;
}

async function collectSysInfo(): Promise<SysInfo> {
  const info: SysInfo = {
    app: 'demos-web-desktop',
    collectedAt: new Date().toISOString(),
    page: typeof location !== 'undefined' ? location.pathname : '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    platform: typeof navigator !== 'undefined' ? navigator.platform : '',
    language: typeof navigator !== 'undefined' ? navigator.language : '',
  };
  try {
    const r = await fetch('/api/device/status', { cache: 'no-store' });
    if (r.ok) info.deviceStatus = await r.json();
  } catch { /* optional */ }
  try {
    const r = await fetch('/api/desktop/node', { cache: 'no-store' });
    if (r.ok) info.nodeStatus = await r.json();
  } catch { /* desktop only — absent on plain web */ }
  return info;
}

export function ReportProblem() {
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState('');
  const [incSys, setIncSys] = useState(true);
  const [incLog, setIncLog] = useState(true);
  const [shot, setShot] = useState<{ name: string; size: number; dataUrl?: string } | null>(null);
  const [sys, setSys] = useState<SysInfo | null>(null);

  const openDialog = async () => {
    setOpen(true);
    setSys(await collectSysInfo());
  };

  const bundle = useMemo(() => {
    const b: Record<string, unknown> = {
      kind: 'demos-bug-report', version: 1,
      description: description.trim() || '(empty)',
      contact: contact.trim() || null,
    };
    if (incSys) b.system = sys ?? 'still collecting';
    if (incLog) b.logTail = getLogTail() || '(no messages captured this session)';
    if (shot) b.screenshot = shot.dataUrl ? { name: shot.name, bytes: shot.size, dataUrl: shot.dataUrl } : { name: shot.name, bytes: shot.size, note: 'over 1.5MB — not embedded' };
    return b;
  }, [description, contact, incSys, incLog, shot, sys]);

  const json = useMemo(() => JSON.stringify(bundle, null, 2), [bundle]);

  const pickShot = (file: File | undefined) => {
    if (!file) { setShot(null); return; }
    if (file.size <= MAX_SCREENSHOT_BYTES && file.type.startsWith('image/')) {
      const rd = new FileReader();
      rd.onload = () => setShot({ name: file.name, size: file.size, dataUrl: String(rd.result) });
      rd.readAsDataURL(file);
    } else {
      setShot({ name: file.name, size: file.size });
    }
  };

  const download = () => {
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `demos-bug-report-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(json); toast({ title: 'Report copied to clipboard' }); }
    catch { toast({ title: 'Copy failed', description: 'Use Download instead.', variant: 'destructive' }); }
  };

  return (
    <>
      <Button variant="outline" onClick={() => void openDialog()}>
        <Bug aria-hidden="true" /> Report a problem
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Report a problem</DialogTitle>
            <DialogDescription>
              Describe what went wrong and choose what to attach. The preview shows exactly what is in
              your report. Opening a draft does not attach or send it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="report-desc">What happened?</Label>
              <Textarea
                id="report-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What you did, what you expected, what happened instead."
                rows={4}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-contact">Contact (optional)</Label>
              <Input
                id="report-contact"
                type="email"
                autoComplete="email"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="Email if you want a follow-up"
              />
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Attach</legend>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={incSys} onCheckedChange={(v) => setIncSys(v === true)} />
                Version, platform &amp; node status
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={incLog} onCheckedChange={(v) => setIncLog(v === true)} />
                Recent messages from this session (errors &amp; warnings, in-memory only)
              </label>
              <div className="flex items-center gap-2 text-sm">
                <Input
                  type="file"
                  accept="image/*"
                  className="h-9 cursor-pointer text-xs file:mr-2 file:cursor-pointer"
                  onChange={(e) => pickShot(e.target.files?.[0])}
                  aria-label="Attach a screenshot file"
                />
              </div>
            </fieldset>

            <div className="space-y-1.5">
              <Label>Preview — exactly what is sent</Label>
              <pre className="max-h-64 overflow-auto rounded-xl border bg-surface-2 p-3 text-xs leading-relaxed">
                {json}
              </pre>
            </div>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button asChild variant="brand">
              <a href={REPORT_MAILTO}><Mail aria-hidden="true" /> Open email draft</a>
            </Button>
            <Button variant="outline" onClick={download}>
              <Download aria-hidden="true" /> Download bundle
            </Button>
            <Button variant="ghost" onClick={() => void copy()}>
              <Copy aria-hidden="true" /> Copy to clipboard
            </Button>
          </DialogFooter>
          <p className="text-xs text-muted-foreground">
            Download the bundle and attach it, or copy and paste the preview into an email to {REPORT_EMAIL}.
            Opening a draft does not attach the report or send it.
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
