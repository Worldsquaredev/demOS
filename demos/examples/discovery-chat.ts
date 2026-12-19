import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import { createReliableMessaging } from '../lib/hybrid/p2p/ReliableMessaging';
import blessed from 'blessed';
import contrib from 'blessed-contrib';
import chalk from 'chalk';
import { multiaddr } from '@multiformats/multiaddr';
import { peerIdFromString } from '@libp2p/peer-id';

// Types
type Message = {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
  type: 'incoming' | 'outgoing' | 'system';
};

type PeerInfo = {
  id: string;
  lastSeen: number;
  status: 'online' | 'away' | 'offline';
};

class DiscoveryChat {
  private p2pService: CoreP2PService;
  private messaging: ReturnType<typeof createReliableMessaging>;
  private screen: blessed.Widgets.Screen;
  private messageList: any;
  private input: blessed.Widgets.TextboxElement;
  private statusBar: blessed.Widgets.BoxElement;
  private peerList: any;
  private messages: Message[] = [];
  private peerId: string = '';
  private selectedPeer: string | null = null;
  private isExiting = false;
  private knownPeers: Map<string, PeerInfo> = new Map();
  private peerCheckInterval: NodeJS.Timeout | null = null;

  constructor() {
    // Initialize P2P services with discovery
    this.p2pService = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [
        // Add bootstrap nodes if available
        // '/dns4/bootstrap1.example.com/tcp/4001/p2p/QmNnooDu7bfjPFoTZYxMNLWUQJyrVwtbZg5gBMjTezGAJN',
        // '/dns4/bootstrap2.example.com/tcp/4001/p2p/QmQCU2EcMqAqQPR2i9bChDtGNJchTbq5TbXJJ16u19uLTa'
      ],
      enableDHT: true,
      enableMDNS: true,
      debug: false
    });

    this.messaging = createReliableMessaging(this.p2pService, {
      debug: false,
      ackTimeout: 5000,
      maxRetries: 3
    });

    this.setupUI();
  }

  private setupUI() {
    // Set up the terminal UI
    this.screen = blessed.screen({
      smartCSR: true,
      title: 'DEMOS P2P Chat with Discovery',
      fullUnicode: true
    });

    // Create a grid for layout
    const grid = new contrib.grid({ rows: 12, cols: 12, screen: this.screen });

    // Header
    grid.set(0, 0, 1, 12, blessed.box, {
      content: `{center}${chalk.bold.cyan('DEMOS P2P Chat with Discovery')}{/center}`,
      tags: true,
      style: { fg: 'white', bg: 'blue' },
      height: 3
    });

    // Peer list (left sidebar)
    this.peerList = grid.set(1, 0, 10, 3, blessed.list, {
      label: ' Peers ',
      keys: true,
      mouse: true,
      interactive: true,
      border: { type: 'line' },
      style: {
        selected: { bg: 'blue' },
        item: { fg: 'white' },
        1: { fg: 'green' } // Online peers
      },
      items: ['Discovering peers...']
    });

    // Message list (main content)
    this.messageList = grid.set(1, 3, 9, 9, contrib.log, {
      label: ' Messages ',
      border: { type: 'line' },
      scrollable: true,
      mouse: true,
      keys: true,
      vi: true,
      alwaysScroll: true,
      scrollbar: { ch: ' ', inverse: true },
      style: { fg: 'white', selected: { bg: 'blue' } }
    });

    // Input box
    this.input = grid.set(10, 3, 1, 9, blessed.textbox, {
      inputOnFocus: true,
      border: { type: 'line' },
      height: 3,
      keys: true,
      mouse: true,
      label: ' Message ',
      style: {
        fg: 'white',
        bg: 'black',
        focus: { border: { fg: 'cyan' } }
      }
    });

    // Status bar
    this.statusBar = grid.set(11, 0, 1, 12, blessed.box, {
      content: 'Initializing...',
      style: { fg: 'white', bg: 'blue' },
      height: 1
    });

    // Set up event listeners
    this.setupEventListeners();
  }

  private setupEventListeners() {
    // Handle window resize
    this.screen.on('resize', () => this.screen.render());

    // Handle Ctrl+C to exit
    this.screen.key(['C-c'], () => this.cleanup());

    // Handle peer selection
    this.peerList.on('select', (item: any) => {
      const peerText = item.getText().trim();
      if (peerText && !peerText.startsWith('No peers')) {
        const peerId = peerText.split(' ')[0];
        this.selectedPeer = peerId;
        this.updateMessageList();
        this.input.focus();
      }
    });

    // Handle input submission
    this.input.key('enter', () => {
      const text = this.input.getValue().trim();
      if (!text || !this.selectedPeer) return;

      this.sendMessage(text);
      this.input.clearValue();
      this.screen.render();
    });
  }

  private async initializeDiscovery() {
    try {
      // Listen for peer discovery events
      this.p2pService.on('peer:discovered', (peerInfo: any) => {
        this.addSystemMessage(`Discovered peer: ${peerInfo.id.toString()}`);
        this.updatePeerInfo(peerInfo.id.toString(), 'online');
      });

      // Listen for peer connection events
      this.p2pService.on('peer:connected', (peerInfo: any) => {
        this.addSystemMessage(`Connected to peer: ${peerInfo.id.toString()}`);
        this.updatePeerInfo(peerInfo.id.toString(), 'online');
      });

      // Listen for peer disconnection events
      this.p2pService.on('peer:disconnected', (peerInfo: any) => {
        this.addSystemMessage(`Peer disconnected: ${peerInfo.id.toString()}`);
        this.updatePeerInfo(peerInfo.id.toString(), 'offline');
      });

      // Periodically check peer status
      this.peerCheckInterval = setInterval(() => {
        this.checkPeerStatus();
      }, 30000); // Check every 30 seconds

    } catch (error) {
      this.addSystemMessage(`Discovery error: ${error.message}`);
    }
  }

  private updatePeerInfo(peerId: string, status: 'online' | 'away' | 'offline') {
    const shortId = peerId.length > 8 ? `${peerId.substring(0, 8)}...` : peerId;
    
    this.knownPeers.set(peerId, {
      id: peerId,
      lastSeen: Date.now(),
      status
    });

    this.updatePeerList();
  }

  private checkPeerStatus() {
    const now = Date.now();
    const awayThreshold = 2 * 60 * 1000; // 2 minutes
    
    this.knownPeers.forEach((peer, peerId) => {
      if (peer.status === 'online' && (now - peer.lastSeen) > awayThreshold) {
        peer.status = 'away';
        this.addSystemMessage(`Peer ${peerId.substring(0, 8)}... is now away`);
      }
    });
    
    this.updatePeerList();
  }

  private updatePeerList() {
    const peers = Array.from(this.knownPeers.entries())
      .filter(([_, info]) => info.status !== 'offline')
      .map(([id, info]) => {
        const statusColor = info.status === 'online' ? 'green' : 'yellow';
        const shortId = id.length > 8 ? `${id.substring(0, 8)}...` : id;
        return `${shortId} {${statusColor}-fg}(${info.status}){/${statusColor}-fg}`;
      });

    this.peerList.setItems(peers.length > 0 ? peers : ['No peers found']);
    this.screen.render();
  }

  private async sendMessage(text: string) {
    if (!this.selectedPeer) return;

    const message: Message = {
      id: Date.now().toString(),
      sender: this.peerId,
      text,
      timestamp: Date.now(),
      type: 'outgoing'
    };

    this.messages.push(message);
    this.updateMessageList();

    try {
      await this.messaging.sendReliable('chat', {
        text,
        timestamp: message.timestamp
      }, this.selectedPeer);

      const index = this.messages.findIndex(m => m.id === message.id);
      if (index !== -1) {
        this.messages[index] = { ...this.messages[index], type: 'outgoing' };
        this.updateMessageList();
      }
    } catch (error) {
      this.addSystemMessage(`Failed to send message: ${error.message}`);
    }
  }

  private updateMessageList() {
    if (!this.selectedPeer) {
      this.messageList.setContent('Select a peer to start chatting');
      this.screen.render();
      return;
    }

    const peerMessages = this.messages.filter(
      m => m.sender === this.selectedPeer || m.sender === this.peerId
    );

    const formattedMessages = peerMessages.map(msg => {
      const time = new Date(msg.timestamp).toLocaleTimeString();
      const prefix = msg.type === 'incoming' 
        ? chalk.green('<< ') 
        : msg.type === 'outgoing' 
          ? chalk.blue('>> ') 
          : chalk.yellow('** ');
      
      return `${chalk.gray(`[${time}]`)} ${prefix} ${msg.text}`;
    });

    this.messageList.setContent(formattedMessages.join('\n'));
    this.messageList.setScrollPerc(100);
    this.screen.render();
  }

  private addSystemMessage(text: string) {
    const message: Message = {
      id: `sys-${Date.now()}`,
      sender: 'system',
      text,
      timestamp: Date.now(),
      type: 'system'
    };
    this.messages.push(message);
    this.updateMessageList();
  }

  private updateStatus(message: string) {
    this.statusBar.setContent(` ${message}`);
    this.screen.render();
  }

  public async start() {
    try {
      // Start P2P services
      await this.p2pService.start();
      this.peerId = this.p2pService.getPeerId();
      
      // Set up message handler
      this.messaging.on('message', this.handleIncomingMessage.bind(this));
      
      // Initialize discovery
      await this.initializeDiscovery();

      // Update UI
      const shortId = this.peerId.length > 8 
        ? `${this.peerId.substring(0, 8)}...` 
        : this.peerId;
      
      this.updateStatus(`Connected as ${shortId} | Press Ctrl+C to exit`);
      this.addSystemMessage(`Welcome to DEMOS P2P Chat (${shortId})`);
      this.addSystemMessage('Discovering peers on the network...');

      // Start discovering peers
      await this.discoverPeers();

      // Focus the input
      this.input.focus();
      this.screen.render();
    } catch (error) {
      this.updateStatus(`Error: ${error.message}`);
      await this.cleanup();
    }
  }

  private async discoverPeers() {
    try {
      // Try to find peers via DHT
      if (this.p2pService.services.dht) {
        this.addSystemMessage('Searching for peers via DHT...');
        // This would use the DHT to find peers
        // In a real implementation, you would use the DHT to find peers
      }

      // mDNS will automatically discover peers on the local network
      this.addSystemMessage('Searching for local peers via mDNS...');
      
    } catch (error) {
      this.addSystemMessage(`Discovery error: ${error.message}`);
    }
  }

  private handleIncomingMessage(msg: any) {
    if (!msg.data?.text || !msg.sender) return;

    // Update peer status
    this.updatePeerInfo(msg.sender, 'online');

    const message: Message = {
      id: msg.id || Date.now().toString(),
      sender: msg.sender,
      text: msg.data.text,
      timestamp: msg.data.timestamp || Date.now(),
      type: 'incoming'
    };

    this.messages.push(message);
    
    if (this.selectedPeer === msg.sender) {
      this.updateMessageList();
    } else {
      this.addSystemMessage(`New message from ${msg.sender.substring(0, 8)}...`);
    }
  }

  public async cleanup() {
    if (this.isExiting) return;
    this.isExiting = true;
    
    try {
      this.updateStatus('Disconnecting...');
      
      // Clear intervals
      if (this.peerCheckInterval) {
        clearInterval(this.peerCheckInterval);
      }
      
      // Stop services
      await this.messaging.stop();
      await this.p2pService.stop();
      
      // Clean up UI
      this.screen.destroy();
      process.exit(0);
    } catch (error) {
      console.error('Error during cleanup:', error);
      process.exit(1);
    }
  }
}

// Start the application
const app = new DiscoveryChat();
app.start().catch(console.error);
