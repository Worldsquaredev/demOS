'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Icons } from '@/components/ui/icons';
import { toast } from '@/components/ui/use-toast';

interface SignatureStatusProps {
  proposalId: string;
  onSign?: () => void;
}

export function SignatureStatus({ proposalId, onSign }: SignatureStatusProps) {
  const { data: session } = useSession();
  const [isLoading, setIsLoading] = useState(false);
  const [signatures, setSignatures] = useState<any[]>([]);
  const [hasSigned, setHasSigned] = useState(false);
  const [showSignModal, setShowSignModal] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [keyStatus, setKeyStatus] = useState<{
    hasKeys: boolean;
    keyRevoked: boolean;
  } | null>(null);

  useEffect(() => {
    fetchSignatures();
    checkKeyStatus();
  }, [proposalId]);

  const fetchSignatures = async () => {
    try {
      const response = await fetch(`/api/proposals/${proposalId}/signatures`);
      if (!response.ok) throw new Error('Failed to fetch endorsements');
      
      const data = await response.json();
      setSignatures(data.signatures || []);
      
      // Check if current user has signed
      if (session?.user?.id) {
        const userSignature = data.signatures.find(
          (s: any) => s.userId === session.user.id && !s.revoked
        );
        setHasSigned(!!userSignature);
      }
    } catch (error) {
      console.error('Error fetching signatures:', error);
      toast({
        title: 'Error',
        description: 'Failed to load endorsements',
        variant: 'destructive',
      });
    }
  };

  const checkKeyStatus = async () => {
    try {
      const response = await fetch('/api/user/keys');
      if (!response.ok) throw new Error('Failed to check key status');
      
      const data = await response.json();
      setKeyStatus({
        hasKeys: data.hasKeys,
        keyRevoked: data.keyRevoked,
      });
    } catch (error) {
      console.error('Error checking key status:', error);
    }
  };

  const handleSign = async () => {
    if (!passphrase) {
      toast({
        title: 'Error',
        description: 'Please enter your passphrase',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch(`/api/proposals/${proposalId}/signatures`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ passphrase }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to endorse proposal');
      }

      toast({
        title: 'Success',
        description: 'Proposal endorsed successfully',
      });
      
      setShowSignModal(false);
      setPassphrase('');
      fetchSignatures();
      if (onSign) onSign();
    } catch (error) {
      console.error('Error signing proposal:', error);
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to endorse proposal',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  if (!session) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Endorsements</CardTitle>
          <CardDescription>Sign in to view or add endorsements</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Endorsements</CardTitle>
            <CardDescription>
              {hasSigned 
                ? 'You have endorsed this proposal' 
                : 'Add your endorsement to this proposal'}
            </CardDescription>
          </div>
          {!hasSigned && (
            <Button 
              onClick={() => setShowSignModal(true)}
              disabled={!keyStatus?.hasKeys || keyStatus?.keyRevoked}
            >
              Endorse Proposal
            </Button>
          )}
        </div>
      </CardHeader>
      
      <CardContent>
        {signatures.length === 0 ? (
          <p className="text-muted-foreground text-sm">No endorsements yet</p>
        ) : (
          <div className="space-y-4">
            {signatures.map((signature) => (
              <div key={signature.id} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                    {signature.user.image && signature.user.image !== 'undefined' && signature.user.image !== 'null' && !signature.user.image.startsWith('ipfs://') ? (
                      <img 
                        src={signature.user.image} 
                        alt={signature.user.name || 'User'} 
                        className="w-full h-full rounded-full"
                        onError={(e) => {
                          // Replace with fallback on error
                          e.currentTarget.style.display = 'none';
                          e.currentTarget.parentElement?.classList.add('flex', 'items-center', 'justify-center');
                        }}
                      />
                    ) : (
                      <Icons.user className="h-5 w-5 text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <p className="font-medium">
                      {signature.user.name || signature.user.email}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Endorsed on {new Date(signature.signedAt).toLocaleDateString()}
                      {signature.revoked && ' (Revoked)'}
                    </p>
                  </div>
                </div>
                {signature.revoked ? (
                  <Icons.xCircle className="h-5 w-5 text-destructive" />
                ) : (
                  <Icons.checkCircle className="h-5 w-5 text-green-500" />
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {/* Sign Modal */}
      {showSignModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background p-6 rounded-lg w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">Endorse Proposal</h3>
            
            {keyStatus?.keyRevoked ? (
              <div className="text-destructive mb-4">
                Your key has been revoked. Please generate a new key pair in your account settings.
              </div>
            ) : !keyStatus?.hasKeys ? (
              <div className="mb-4">
                <p className="mb-4">You need to generate a PGP key pair before you can endorse proposals.</p>
                <Button onClick={() => window.location.href = '/settings/keys'}>
                  Generate Key Pair
                </Button>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground mb-4">
                  Enter your passphrase to endorse this proposal. This action cannot be undone.
                </p>
                <div className="space-y-4">
                  <div>
                    <label htmlFor="passphrase" className="block text-sm font-medium mb-1">
                      Passphrase
                    </label>
                    <input
                      id="passphrase"
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      className="w-full p-2 border rounded"
                      placeholder="Enter your passphrase"
                    />
                  </div>
                  <div className="flex justify-end space-x-2">
                    <Button 
                      variant="outline" 
                      onClick={() => setShowSignModal(false)}
                      disabled={isLoading}
                    >
                      Cancel
                    </Button>
                    <Button 
                      onClick={handleSign}
                      disabled={isLoading || !passphrase}
                    >
                      {isLoading ? (
                        <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Icons.pen className="mr-2 h-4 w-4" />
                      )}
                      Endorse
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
