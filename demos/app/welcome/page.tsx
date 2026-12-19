"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { CharterGate } from '@/components/shell/charter-gate';
import { hasCharterAck, SETUP_LANDING } from '@/lib/ui/local-prefs';

type Step = "choose" | "create" | "restore" | "charter" | "backup";

export default function WelcomePage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");

  // Account fields
  const [displayName, setDisplayName] = useState("");
  const [deviceLabel, setDeviceLabel] = useState("Windows PC");
  const [pinConfirm, setPinConfirm] = useState("");

  // Restore fields
  const [fileText, setFileText] = useState("");
  const [passphrase, setPassphrase] = useState("");

  // Backup fields
  const [backupPass, setBackupPass] = useState("");
  const [backupPassConfirm, setBackupPassConfirm] = useState("");
  const [backupSaved, setBackupSaved] = useState(false);
  const [savedTo, setSavedTo] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/device/status")
      .then((r) => r.json())
      .then((s) => {
        if (s.hasAccount) router.replace(s.unlocked ? SETUP_LANDING : "/login");
      })
      .catch(() => {});
  }, [router]);

  const enterApp = async (pinToUse: string) => {
    const res = await signIn("device", { pin: pinToUse, redirect: false });
    if (res?.error) {
      setError("The account was created but unlocking it failed — try signing in on the unlock page.");
      return;
    }
    window.location.assign(SETUP_LANDING);
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pin !== pinConfirm) {
      setError("The PINs don't match.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/device/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: displayName.trim(), deviceLabel, pin }),
      });
      if (!res.ok) throw new Error((await res.json())?.error ?? "create-failed");
      setStep(hasCharterAck() ? "backup" : "charter");
    } catch (err) {
      setError("Couldn't create the account. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const restore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/device/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileText, passphrase, pin, deviceLabel }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          body?.error === "wrong-passphrase"
            ? "That passphrase doesn't unlock this backup file."
            : body?.error === "corrupt" || body?.error === "unsupported"
              ? "That file isn't a readable demOS backup."
              : "Couldn't restore the account. Please try again.",
        );
        return;
      }
      setStep(hasCharterAck() ? "backup" : "charter");
    } finally {
      setBusy(false);
    }
  };

  const saveBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (backupPass !== backupPassConfirm) {
      setError("The passphrases don't match.");
      return;
    }
    setBusy(true);
    try {
      // The backup route needs an unlocked session, so sign in before exporting.
      const auth = await signIn("device", { pin, redirect: false });
      if (auth?.error) {
        setError("The account was created but unlocking it failed — try signing in on the unlock page.");
        return;
      }
      const res = await fetch("/api/device/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin, passphrase: backupPass }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error ?? "backup-failed");
      const blob = new Blob([body.fileText], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = body.fileName;
      a.click();
      URL.revokeObjectURL(a.href);
      setSavedTo(typeof body.savedTo === "string" ? body.savedTo : null);
      setBackupSaved(true);
    } catch {
      setError("Couldn't create the backup file. You can make one later in Settings › Backup.");
    } finally {
      setBusy(false);
    }
  };

  if (step === 'charter') return <CharterGate onDone={() => setStep('backup')} />;

  return (
    <div className="container mx-auto max-w-xl px-4 py-14">
      <h1 className="font-display text-3xl font-extrabold">Welcome to demOS</h1>
      <p className="mt-3 text-muted-foreground">
        demOS keeps your account on your devices, not on a server. No email, no password — your devices are your identity.
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {step === "choose" && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setStep("create")}
            className="surface p-5 text-left transition hover:border-primary"
          >
            <h2 className="font-display text-lg font-bold">Create account</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Start fresh on this device. Takes a minute.
            </p>
          </button>
          <button
            type="button"
            onClick={() => setStep("restore")}
            className="surface p-5 text-left transition hover:border-primary"
          >
            <h2 className="font-display text-lg font-bold">Restore account</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Bring back an account you saved from another device.
            </p>
          </button>
          <button
            type="button"
            onClick={() => router.push('/link?mode=join')}
            className="text-sm font-medium text-primary underline underline-offset-4 hover:no-underline sm:col-span-2 justify-self-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Link to my account on my phone
          </button>
        </div>
      )}

      {step === "create" && (
        <form onSubmit={createAccount} className="surface mt-8 space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">Create a new account</h2>
          <div className="space-y-1.5">
            <Label htmlFor="display-name">Nickname</Label>
            <Input
              id="display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoComplete="nickname"
            />
            <p className="text-xs text-muted-foreground">
              Everyone in your communities sees this. Don't use your real name unless you want people
              to know it. Leave it blank for a generated name.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="device-label">Device name</Label>
            <Input
              id="device-label"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pin">PIN (at least 6 characters)</Label>
            <Input
              id="pin"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pin-confirm">Confirm PIN</Label>
            <Input
              id="pin-confirm"
              type="password"
              value={pinConfirm}
              onChange={(e) => setPinConfirm(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
            />
          </div>
          <p className="text-sm text-muted-foreground">
            If you lose your PIN, the only way back into the account is a backup file — you&apos;ll
            get the chance to save one next.
          </p>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create account"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep("choose")}>
              Back
            </Button>
          </div>
        </form>
      )}

      {step === "restore" && (
        <form onSubmit={restore} className="surface mt-8 space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">Restore from a backup file</h2>
          <div className="space-y-1.5">
            <Label htmlFor="backup-file">Backup file</Label>
            <Input
              id="backup-file"
              type="file"
              accept="application/json,.json"
              required
              onChange={async (e) => {
                const f = e.target.files?.[0];
                setFileText(f ? await f.text() : "");
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="restore-pass">Backup passphrase</Label>
            <Input
              id="restore-pass"
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="restore-pin">New PIN for this device</Label>
            <Input
              id="restore-pin"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              minLength={6}
              required
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="restore-device">Device name</Label>
            <Input
              id="restore-device"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
              required
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || !fileText}>
              {busy ? "Restoring…" : "Restore account"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep("choose")}>
              Back
            </Button>
          </div>
        </form>
      )}

      {step === "backup" && (
        <form onSubmit={saveBackup} className="surface mt-8 space-y-4 p-5">
          <h2 className="font-display text-lg font-bold">Save a backup</h2>
          <p className="text-sm text-muted-foreground">
            A backup file is the only way to get your account back if this device is lost. Protect it
            with a passphrase — if you lose the file or forget the passphrase, the account can&apos;t
            be recovered.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="backup-pass">Backup passphrase (at least 12 characters)</Label>
            <Input
              id="backup-pass"
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              minLength={12}
              required
              autoComplete="new-password"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="backup-pass-confirm">Confirm passphrase</Label>
            <Input
              id="backup-pass-confirm"
              type="password"
              value={backupPassConfirm}
              onChange={(e) => setBackupPassConfirm(e.target.value)}
              minLength={12}
              required
              autoComplete="new-password"
            />
          </div>
          {backupSaved ? (
            <div role="status" className="space-y-2 rounded-xl border p-3 text-sm">
              {savedTo ? (
                <>
                  <p>Backup saved to:</p>
                  <p className="break-all font-mono text-xs">{savedTo}</p>
                  <p className="text-muted-foreground">
                    Move a copy somewhere off this device (a USB drive or encrypted cloud storage), and
                    keep the passphrase somewhere safe too.
                  </p>
                  <Button size="sm" variant="outline" shape="pill" type="button" onClick={() => { void fetch("/api/device/backup/reveal", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); }}>
                    Show in folder
                  </Button>
                </>
              ) : (
                <p className="text-muted-foreground">
                  Backup file downloaded. Move a copy somewhere off this device (a USB drive or
                  encrypted cloud storage).
                </p>
              )}
              <div>
                <Button type="button" onClick={() => window.location.assign(SETUP_LANDING)}>
                  Continue
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Download backup file"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => void enterApp(pin)}>
                Skip for now
              </Button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
