"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle, Lock } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);

  const refreshStatus = async () => {
    try {
      const s = await fetch("/api/device/status").then((r) => r.json());
      if (!s.hasAccount) {
        router.replace("/welcome");
        return;
      }
      setLockedUntil(s.lockedUntil && s.lockedUntil > Date.now() ? s.lockedUntil : null);
    } catch {
      // Status unavailable — stay on the form.
    }
  };

  useEffect(() => {
    void refreshStatus();
    const t = setInterval(refreshStatus, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lockSeconds = lockedUntil ? Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000)) : 0;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn("device", { pin, redirect: false });
      if (result?.error) {
        await refreshStatus();
        setError(result.error === "unlock-state-save-failed"
          ? "Couldn't save the unlock state. Try again."
          : "That PIN didn't unlock this device.");
      } else {
        const callbackUrl = new URLSearchParams(window.location.search).get("callbackUrl");
        const safeTarget =
          callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
            ? callbackUrl
            : "/dashboard";
        window.location.assign(safeTarget);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container mx-auto max-w-md px-4 py-16">
      <Card className="shadow-lg">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold text-center">Unlock demOS</CardTitle>
          <CardDescription className="text-center">
            Enter the PIN for the account on this device.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {lockSeconds > 0 && (
            <Alert variant="destructive" className="mb-4">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                Too many wrong PINs. Try again in about {lockSeconds}s.
              </AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="pin">PIN</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="pin"
                  type="password"
                  autoComplete="current-password"
                  className="pl-10"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  disabled={busy || lockSeconds > 0}
                  required
                />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={busy || !pin || lockSeconds > 0}>
              {busy ? "Unlocking…" : "Unlock"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
