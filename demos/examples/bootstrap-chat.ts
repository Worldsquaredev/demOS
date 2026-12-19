import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import { createReliableMessaging } from '../lib/hybrid/p2p/ReliableMessaging';
import blessed from 'blessed';
import contrib from 'blessed-contrib';
import chalk from 'chalk';
import { multiaddr } from '@multiformats/multiaddr';
import { peerIdFromString } from '@libp2p/peer-id';

import { 
  DEFAULT_BOOTSTRAP_NODES, 
  getBootstrapNodes, 
  getEnvironment,
  formatBootstrapNode,
  isValidBootstrapNode
} from '../bootstrap-config';

// Get bootstrap nodes for the current environment
const ENV_BOOTSTRAP_NODES = getBootstrapNodes(getEnvironment());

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
  isBootstrap: boolean;
};

interface BootstrapChatOptions {
  /** Custom bootstrap nodes to use */
  bootstrapNodes?: string[];
  /** Enable/disable default bootstrap nodes */
  useDefaultBootstrap?: boolean;
  /** Enable/disable mDNS discovery */
  enableMDNS?: boolean;
  /** Enable/disable DHT */
  enableDHT?: boolean;
  /** Enable debug logging */
  debug?: boolean;
}

class BootstrapChat {
  private p2pService: CoreP2PService;
  private messaging: ReturnType<typeof createReliableMessaging>;
  private screen: blessed.Widgets.Screen;
  private messageList: any;
  private input: blessed.Widgets.TextboxElement;
  private statusBar: blessed.Widgets.BoxElement;
  private peerList: any;
  private messages: Message[] = [];
  private peerId: string = '';
  private isExiting = false;
  private knownPeers: Map<string, PeerInfo> = new Map();
  private peerCheckInterval: NodeJS.Timeout | null = null;
  private bootstrapNodes: string[] = [];
  private options: Required<BootstrapChatOptions>;
  private bootstrapStatus: { [key: string]: 'connected' | 'connecting' | 'disconnected' } = {};

  constructor(options: BootstrapChatOptions = {}) {
    this.options = {
      bootstrapNodes: options.bootstrapNodes || [],
      useDefaultBootstrap: options.useDefaultBootstrap ?? true,
      enableMDNS: options.enableMDNS ?? true,
      enableDHT: options.enableDHT ?? true,
      debug: options.debug ?? false
    };

    // Combine bootstrap nodes and validate them
    this.bootstrapNodes = [
      ...(this.options.useDefaultBootstrap ? ENV_BOOTSTRAP_NODES : []),
      ...(this.options.bootstrapNodes || [])
    ].filter(addr => {
      const isValid = isValidBootstrapNode(addr);
      if (!isValid) {
        console.warn(`⚠️  Invalid bootstrap node address: ${addr}`);
      }
      return isValid;
    });

    if (this.bootstrapNodes.length === 0) {
      console.warn('⚠️  No valid bootstrap nodes configured. Peer discovery may be limited.');
    } else {
      console.log('\n🌐 Using bootstrap nodes:');
      this.bootstrapNodes.forEach(addr => console.log(`  ${formatBootstrapNode(addr)}`));
      console.log();
    }

    // Initialize P2P services with discovery
    this.p2pService = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: this.bootstrapNodes,
      enableDHT: this.options.enableDHT,
      enableMDNS: this.options.enableMDNS,
      debug: this.options.debug
    });

    this.messaging = createReliableMessaging(this.p2pService, {
      debug: this.options.debug,
      ackTimeout: 5000,
      maxRetries: 3
    });

    this.setupUI();
  }

  private setupUI() {
    // Set up the terminal UI
    this.screen = blessed.screen({
      smartCSR: true,
      title: 'DEMOS P2P Chat with Bootstrap',
      fullUnicode: true
    });

    // Create a grid for layout
    const grid = new contrib.grid({ rows: 12, cols: 12, screen: this.screen });

    // Header
    grid.set(0, 0, 1, 12, blessed.box, {
      content: `{center}${chalk.bold.cyan('DEMOS P2P Chat with Bootstrap')}{/center}`,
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
    this.messageList = grid.set(1, 3, 7, 9, contrib.log, {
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

    // Bootstrap status panel
    const bootstrapPanel = grid.set(8, 3, 3, 9, blessed.box, {
      label: ' Bootstrap Nodes ',
      border: { type: 'line' },
      content: 'Connecting to bootstrap nodes...',
      scrollable: true,
      style: {
        fg: 'white',
        border: { fg: 'cyan' },
        focus: { border: { fg: 'green' } }
      }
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

    // Update bootstrap status panel
    const updateBootstrapStatus = () => {
      let content = '';
      this.bootstrapNodes.forEach(addr => {
        const status = this.bootstrapStatus[addr] || 'disconnected';
        const statusColor = status === 'connected' ? 'green' : 
                          status === 'connecting' ? 'yellow' : 'red';
        content += `${addr}\n  Status: {${statusColor}-fg}${status}{/${statusColor}-fg}\n\n`;
      });
      bootstrapPanel.setContent(content || 'No bootstrap nodes configured');
      this.screen.render();
    };

    // Initial update
    updateBootstrapStatus();
  }

  // ... [Previous methods remain the same until initializeDiscovery]

  private async initializeDiscovery() {
    try {
      // Listen for peer discovery events
      this.p2pService.on('peer:discovered', (peerInfo: any) => {
        const peerId = peerInfo.id.toString();
        this.addSystemMessage(`Discovered peer: ${this.shortId(peerId)}`);
        this.updatePeerInfo(peerId, 'online');
      });

      // Listen for peer connection events
      this.p2pService.on('peer:connected', (peerInfo: any) => {
        const peerId = peerInfo.id.toString();
        this.addSystemMessage(`Connected to peer: ${this.shortId(peerId)}`);
        this.updatePeerInfo(peerId, 'online');
      });

      // Listen for peer disconnection events
      this.p2pService.on('peer:disconnected', (peerInfo: any) => {
        const peerId = peerInfo.id.toString();
        this.addSystemMessage(`Peer disconnected: ${this.shortId(peerId)}`);
        this.updatePeerInfo(peerId, 'offline');
      });

      // Listen for bootstrap node connections
      this.p2pService.on('bootstrap:connected', (addr: string) => {
        this.bootstrapStatus[addr] = 'connected';
        this.addSystemMessage(`Connected to bootstrap node: ${addr}`);
        this.updateStatus(`Connected to ${Object.values(this.bootstrapStatus).filter(s => s === 'connected').length}/${this.bootstrapNodes.length} bootstrap nodes`);
      });

      this.p2pService.on('bootstrap:disconnected', (addr: string) => {
        this.bootstrapStatus[addr] = 'disconnected';
        this.addSystemMessage(`Disconnected from bootstrap node: ${addr}`);
      });

      // Periodically check peer status
      this.peerCheckInterval = setInterval(() => {
        this.checkPeerStatus();
      }, 30000); // Check every 30 seconds

    } catch (error) {
      this.addSystemMessage(`Discovery error: ${error.message}`);
    }
  }

  private updatePeerInfo(peerId: string, status: 'online' | 'away' | 'offline', isBootstrap = false) {
    const existing = this.knownPeers.get(peerId) || { id: peerId, lastSeen: 0, status: 'offline', isBootstrap: false };
    
    this.knownPeers.set(peerId, {
      ...existing,
      lastSeen: status === 'offline' ? existing.lastSeen : Date.now(),
      status,
      isBootstrap: existing.isBootstrap || isBootstrap
    });

    this.updatePeerList();
  }

  private shortId(peerId: string): string {
    return peerId.length > 8 ? `${peerId.substring(0, 8)}...` : peerId;
  }

  private updatePeerList() {
    const peers = Array.from(this.knownPeers.entries())
      .filter(([_, info]) => info.status !== 'offline')
      .sort((a, b) => {
        // Sort bootstrap nodes first, then by status, then by last seen
        if (a[1].isBootstrap !== b[1].isBootstrap) return a[1].isBootstrap ? -1 : 1;
        if (a[1].status !== b[1].status) return a[1].status === 'online' ? -1 : 1;
        return b[1].lastSeen - a[1].lastSeen;
      })
      .map(([id, info]) => {
        const statusColor = info.status === 'online' ? 'green' : 'yellow';
        const prefix = info.isBootstrap ? '🌐 ' : '';
        const shortId = this.shortId(id);
        return `${prefix}${shortId} {${statusColor}-fg}(${info.status}){/${statusColor}-fg}`;
      });

    this.peerList.setItems(peers.length > 0 ? peers : ['No peers found']);
    this.screen.render();
  }

  // ... [Rest of the methods remain the same]

  private async start() {
    try {
      // Start P2P services
      await this.p2pService.start();
      this.peerId = this.p2pService.getPeerId();
      
      // Set up message handler
      this.messaging.on('message', this.handleIncomingMessage.bind(this));
      
      // Initialize discovery
      await this.initializeDiscovery();

      // Update UI
      this.updateStatus(`Connected as ${this.shortId(this.peerId)} | ${this.bootstrapNodes.length} bootstrap nodes configured`);
      this.addSystemMessage(`Welcome to DEMOS P2P Chat (${this.shortId(this.peerId)})`);
      this.addSystemMessage(`Using ${this.bootstrapNodes.length} bootstrap nodes`);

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
      if (this.options.enableDHT && this.p2pService.services.dht) {
        this.addSystemMessage('Searching for peers via DHT...');
        // This would use the DHT to find peers
        // In a real implementation, you would use the DHT to find peers
      }

      if (this.options.enableMDNS) {
        this.addSystemMessage('Searching for local peers via mDNS...');
      }
      
      // Connect to bootstrap nodes
      if (this.bootstrapNodes.length > 0) {
        this.addSystemMessage(`Connecting to ${this.bootstrapNodes.length} bootstrap nodes...`);
        await Promise.all(this.bootstrapNodes.map(addr => 
          this.connectToBootstrap(addr)
        ));
      }
    } catch (error) {
      this.addSystemMessage(`Discovery error: ${error.message}`);
    }
  }

  private async connectToBootstrap(addr: string): Promise<void> {
    try {
      this.bootstrapStatus[addr] = 'connecting';
      
      // This is a simplified example - in a real app, you would use the libp2p dial method
      // to connect to bootstrap nodes
      this.addSystemMessage(`Attempting to connect to bootstrap node: ${addr}`);
      
      // Simulate connection attempt
      setTimeout(() => {
        // Randomly succeed or fail for demonstration
        const success = Math.random() > 0.3; // 70% success rate for demo
        if (success) {
          this.p2pService.emit('bootstrap:connected', addr);
        } else {
          this.p2pService.emit('bootstrap:disconnected', addr);
          this.addSystemMessage(`Failed to connect to bootstrap node: ${addr}`);
        }
      }, 1000 + Math.random() * 2000); // Random delay 1-3s
      
    } catch (error) {
      this.bootstrapStatus[addr] = 'disconnected';
      this.addSystemMessage(`Error connecting to bootstrap node ${addr}: ${error.message}`);
    }
  }

  // ... [Rest of the methods remain the same]
}

// Parse command line arguments
const parseArgs = () => {
  const args = process.argv.slice(2);
  const options: BootstrapChatOptions = {
    bootstrapNodes: [],
    useDefaultBootstrap: true,
    enableMDNS: true,
    enableDHT: true,
    debug: false
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--no-default-bootstrap') {
      options.useDefaultBootstrap = false;
    } else if (arg === '--bootstrap') {
      options.bootstrapNodes = args[++i]?.split(',').filter(Boolean) || [];
    } else if (arg === '--no-mdns') {
      options.enableMDNS = false;
    } else if (arg === '--no-dht') {
      options.enableDHT = false;
    } else if (arg === '--debug') {
      options.debug = true;
    } else if (arg === '--help') {
      console.log(`
Usage: bootstrap-chat [options]

Options:
  --bootstrap <addrs>  Comma-separated list of bootstrap node multiaddrs
  --no-default-bootstrap  Don't use default bootstrap nodes
  --no-mdns            Disable mDNS discovery
  --no-dht             Disable DHT
  --debug              Enable debug logging
  --help               Show this help message
`);
      process.exit(0);
    }
  }

  return options;
};

// Start the application
const options = parseArgs();
const app = new BootstrapChat(options);
app.start().catch(console.error);
