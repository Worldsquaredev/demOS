'use client';

import { useState, useEffect } from 'react';
import { useP2PSubscription, useP2PPublish, useP2PConnection } from '@/hooks/useP2P';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Copy, RefreshCw } from 'lucide-react';

export function P2PDemo() {
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<Array<{ text: string; timestamp: Date }>>([]);
  const [peerAddress, setPeerAddress] = useState('');
  const { publish } = useP2PPublish();
  const { isConnected, peerId, peers, connectToPeer } = useP2PConnection();

  // Handle incoming messages
  useP2PSubscription<{ text: string }>('demo-chat', (data) => {
    setMessages(prev => [...prev, { text: data.text, timestamp: new Date() }]);
  });

  const handleSendMessage = async () => {
    if (!message.trim()) return;
    
    try {
      await publish('demo-chat', { text: message });
      setMessage('');
    } catch (error) {
      console.error('Failed to send message:', error);
    }
  };

  const handleConnectToPeer = async () => {
    if (!peerAddress) return;
    
    try {
      await connectToPeer(peerAddress);
      setPeerAddress('');
    } catch (error) {
      console.error('Failed to connect to peer:', error);
    }
  };

  const copyPeerId = () => {
    if (!peerId) return;
    navigator.clipboard.writeText(peerId);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>P2P Connection</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="flex items-center space-x-2">
              <span className="font-medium">Status:</span>
              <Badge variant={isConnected ? 'default' : 'destructive'}>
                {isConnected ? 'Connected' : 'Disconnected'}
              </Badge>
            </div>
            
            <div>
              <p className="text-sm font-medium mb-1">Your Peer ID:</p>
              <div className="flex items-center space-x-2">
                <code className="text-sm bg-muted px-2 py-1 rounded flex-1 overflow-x-auto">
                  {peerId || 'Loading...'}
                </code>
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={copyPeerId}
                  disabled={!peerId}
                >
                  <Copy className="h-4 w-4 mr-1" />
                  Copy
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">Connect to another peer:</p>
              <div className="flex space-x-2">
                <Input
                  placeholder="Enter peer address (e.g., /ip4/...)"
                  value={peerAddress}
                  onChange={(e) => setPeerAddress(e.target.value)}
                  className="flex-1"
                />
                <Button onClick={handleConnectToPeer} disabled={!peerAddress}>
                  Connect
                </Button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium">Connected Peers ({peers.length}):</p>
                <Button variant="ghost" size="sm" onClick={() => {}}>
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Refresh
                </Button>
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto p-2 bg-muted/50 rounded">
                {peers.length > 0 ? (
                  peers.map((peer, index) => (
                    <div key={index} className="text-sm font-mono p-1 bg-background rounded">
                      {peer}
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No peers connected</p>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>P2P Chat Demo</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="h-64 overflow-y-auto border rounded p-4 bg-muted/50">
              {messages.length > 0 ? (
                messages.map((msg, index) => (
                  <div key={index} className="mb-2">
                    <div className="text-xs text-muted-foreground">
                      {msg.timestamp.toLocaleTimeString()}
                    </div>
                    <div className="bg-background p-2 rounded">
                      {msg.text}
                    </div>
                  </div>
                ))
              ) : (
                <div className="h-full flex items-center justify-center text-muted-foreground">
                  No messages yet. Send a message to get started!
                </div>
              )}
            </div>
            <div className="flex space-x-2">
              <Input
                placeholder="Type a message..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                className="flex-1"
              />
              <Button onClick={handleSendMessage} disabled={!message.trim()}>
                Send
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
