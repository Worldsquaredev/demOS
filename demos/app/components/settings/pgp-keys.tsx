'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Icons } from '@/components/ui/icons';
import { toast } from '@/components/ui/use-toast';
import { usePgp } from '@/contexts/PgpContext';
import { KeyStatus } from '@/types/pgp';

export function PgpKeys() {
  const { data: session } = useSession();
  const router = useRouter();
  const [showGenerateForm, setShowGenerateForm] = useState(false);
  const [showRevokeForm, setShowRevokeForm] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  
  const {
    keyStatus,
    revocationCertificate,
    isLoading,
    generateKeys,
    revokeKeys,
    refreshKeyStatus: fetchKeyStatus
  } = usePgp();
  
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);

  useEffect(() => {
    fetchKeyStatus();
  }, [fetchKeyStatus]);

  const handleGenerateKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!passphrase) {
      toast({
        title: 'Error',
        description: 'Passphrase is required',
        variant: 'destructive',
      });
      return;
    }

    if (passphrase !== confirmPassphrase) {
      toast({
        title: 'Error',
        description: 'Passphrases do not match',
        variant: 'destructive',
      });
      return;
    }

    setIsGenerating(true);
    try {
      await generateKeys(passphrase);
      setShowGenerateForm(false);
      setPassphrase('');
      setConfirmPassphrase('');
    } catch (error) {
      console.error('Error generating keys:', error);
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to generate keys',
        variant: 'destructive',
      });
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRevokeKeys = async (e: React.MouseEvent) => {
    e.preventDefault();
    
    if (!window.confirm('Are you sure you want to revoke your PGP keys? This action cannot be undone.')) {
      return;
    }

    setIsRevoking(true);
    try {
      const success = await revokeKeys();
      if (success) {
        setShowRevokeForm(false);
      }
    } catch (error) {
      console.error('Error revoking keys:', error);
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to revoke keys',
        variant: 'destructive',
      });
    } finally {
      setIsRevoking(false);
    }
  };

  if (!session) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>PGP Keys</CardTitle>
          <CardDescription>Sign in to manage your PGP keys</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  // If we're showing the revocation certificate
  if (revocationCertificate) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>PGP Key Generated</CardTitle>
          <CardDescription>
            Your PGP key pair has been generated successfully. Please save your revocation certificate:
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="bg-muted p-4 rounded-md">
              <pre className="text-xs overflow-auto max-h-60">
                {revocationCertificate}
              </pre>
            </div>
            <p className="text-sm text-muted-foreground">
              <strong>Important:</strong> Save this revocation certificate in a secure location. 
              You will need it to revoke your keys if you lose access to your account.
            </p>
            <Button 
              onClick={() => {
                // The revocation certificate is managed by the context
                setPassphrase('');
                setConfirmPassphrase('');
              }}
            >
              I've saved my revocation certificate
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>PGP Keys</CardTitle>
        <CardDescription>
          Manage your PGP key pair for endorsing proposals
        </CardDescription>
      </CardHeader>
      <CardContent>
        {keyStatus === null ? (
          <div>Loading...</div>
        ) : keyStatus.hasKeys ? (
          <div className="space-y-6">
            <div className="p-4 border rounded-md bg-muted/50">
              <div className="flex items-center space-x-3">
                {keyStatus.keyRevoked ? (
                  <Icons.alertCircle className="h-5 w-5 text-destructive" />
                ) : (
                  <Icons.checkCircle className="h-5 w-5 text-green-500" />
                )}
                <div>
                  <h3 className="font-medium">
                    {keyStatus.keyRevoked ? 'Keys Revoked' : 'Active Keys'}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {keyStatus.keyRevoked 
                      ? `Revoked on ${new Date(keyStatus.keyRevokedAt || '').toLocaleDateString()}`
                      : 'Your PGP keys are active and ready to use'}
                  </p>
                </div>
              </div>
            </div>

            {!keyStatus.keyRevoked && (
              <div className="space-y-4">
                <Button 
                  variant="outline" 
                  className="w-full"
                  onClick={() => setShowRevokeForm(true)}
                  disabled={isRevoking}
                >
                  {isRevoking ? (
                    <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Icons.trash className="mr-2 h-4 w-4" />
                  )}
                  Revoke Keys
                </Button>

                {showRevokeForm && (
                  <div className="mt-4 p-4 border rounded-md bg-muted/50">
                    <p className="text-sm text-muted-foreground mb-4">
                      Are you sure you want to revoke your PGP keys? This will invalidate all 
                      existing endorsements and you'll need to generate new keys to endorse proposals.
                    </p>
                    <div className="flex justify-end space-x-2">
                      <Button 
                        variant="outline" 
                        onClick={() => setShowRevokeForm(false)}
                        disabled={isRevoking}
                      >
                        Cancel
                      </Button>
                      <Button 
                        variant="destructive"
                        onClick={handleRevokeKeys}
                        disabled={isRevoking}
                      >
                        {isRevoking ? (
                          <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Icons.trash className="mr-2 h-4 w-4" />
                        )}
                        Revoke Keys
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="p-4 border rounded-md bg-muted/50">
              <div className="flex items-center space-x-3">
                <Icons.alertCircle className="h-5 w-5 text-amber-500" />
                <div>
                  <h3 className="font-medium">No PGP Keys Found</h3>
                  <p className="text-sm text-muted-foreground">
                    Generate a PGP key pair to endorse proposals
                  </p>
                </div>
              </div>
            </div>

            {!showGenerateForm ? (
              <Button 
                className="w-full"
                onClick={() => setShowGenerateForm(true)}
              >
                <Icons.key className="mr-2 h-4 w-4" />
                Generate PGP Key Pair
              </Button>
            ) : (
              <form onSubmit={handleGenerateKeys} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="passphrase">Passphrase</Label>
                  <Input
                    id="passphrase"
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Enter a secure passphrase"
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    This passphrase will be used to protect your private key. Make sure to remember it.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirmPassphrase">Confirm Passphrase</Label>
                  <Input
                    id="confirmPassphrase"
                    type="password"
                    value={confirmPassphrase}
                    onChange={(e) => setConfirmPassphrase(e.target.value)}
                    placeholder="Confirm your passphrase"
                    required
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowGenerateForm(false);
                      setPassphrase('');
                      setConfirmPassphrase('');
                    }}
                    disabled={isGenerating}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isGenerating || !passphrase || passphrase !== confirmPassphrase}>
                    {isGenerating ? (
                      <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Icons.key className="mr-2 h-4 w-4" />
                    )}
                    Generate Keys
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
