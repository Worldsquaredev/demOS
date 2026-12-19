import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService';
import { createReliableMessaging } from '../lib/hybrid/p2p/ReliableMessaging';
import blessed from 'blessed';
import contrib from 'blessed-contrib';
import chalk from 'chalk';

// Types
type Message = {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
  type: 'incoming' | 'outgoing' | 'system';
};

class EnhancedChatUI {
  private p2pService: CoreP2PService;
  private messaging: ReturnType<typeof createReliableMessaging>;
  private screen: blessed.Widgets.Screen;
  private messageList: any; // blessed-contrib ListTable
  private input: blessed.Widgets.TextboxElement;
  private statusBar: blessed.Widgets.BoxElement;
  private peerList: any; // blessed-contrib.ListBarElement
  private messages: Message[] = [];
  private peerId: string = '';
  private selectedPeer: string | null = null;
  private isExiting = false;

  constructor() {
    // Initialize P2P services
    this.p2pService = new CoreP2PService({
      listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
      bootstrapPeers: [],
      debug: false
    });

    this.messaging = createReliableMessaging(this.p2pService, {
      debug: false,
      ackTimeout: 5000,
      maxRetries: 3
    });

    // Set up the terminal UI
    this.screen = blessed.screen({
      smartCSR: true,
      title: 'DEMOS P2P Chat',
      fullUnicode: true
    });

    // Create a grid for layout
    const grid = new contrib.grid({ rows: 12, cols: 12, screen: this.screen });

    // Header
    const header = grid.set(0, 0, 1, 12, blessed.box, {
      content: `{center}${chalk.bold.cyan('DEMOS P2P Chat')}{/center}`,
      tags: true,
      style: {
        fg: 'white',
        bg: 'blue'
      },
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
      items: ['Connecting...']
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
      scrollbar: {
        ch: ' ',
        inverse: true
      },
      style: {
        fg: 'white',
        selected: { bg: 'blue' }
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
        focus: {
          border: { fg: 'cyan' }
        }
      }
    });

    // Status bar
    this.statusBar = grid.set(11, 0, 1, 12, blessed.box, {
      content: 'Initializing...',
      style: {
        fg: 'white',
        bg: 'blue'
      },
      height: 1
    });

    // Set up event listeners
    this.setupEventListeners();
  }


  private setupEventListeners() {
    // Handle window resize
    this.screen.on('resize', () => {
      this.screen.render();
    });

    // Handle Ctrl+C to exit
    this.screen.key(['C-c'], () => this.cleanup());

    // Handle peer selection
    this.peerList.on('select', (item: any, index: number) => {
      const peerId = item.getText().trim();
      if (peerId && !peerId.startsWith('No peers')) {
        this.selectedPeer = peerId.split(' ')[0];
        this.updateMessageList();
        this.input.focus();
      }
    });

    // Handle input submission
    this.input.key('enter', () => {
      const text = this.input.getValue().trim();
      if (!text) return;

      if (!this.selectedPeer) {
        this.addSystemMessage('Please select a peer first');
        return;
      }


      // Send the message
      this.sendMessage(text);
      this.input.clearValue();
      this.screen.render();
    });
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

    // Add to message list
    this.messages.push(message);
    this.updateMessageList();

    try {
      // Send via reliable messaging
      await this.messaging.sendReliable('chat', {
        text,
        timestamp: message.timestamp
      }, this.selectedPeer);

      // Update message status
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

    // Filter messages for the selected peer
    const peerMessages = this.messages.filter(
      m => m.sender === this.selectedPeer || m.sender === this.peerId
    );

    // Format messages for display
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
    this.messageList.setScrollPerc(100); // Auto-scroll to bottom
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

  private updatePeerList(peers: string[]) {
    this.peerList.setItems(peers.length > 0 
      ? peers 
      : ['No peers connected']
    );
    this.screen.render();
  }

  private updateStatus(message: string) {
    this.statusBar.setContent(` ${message}`);
    this.screen.render();
  }

  public async start() {
    try {
      // Start P2P services
      await this.p2pService.start();
      this.peerId = this.p2pService.getPeerId().substring(0, 8) + '...';
      
      // Set up message handler
      this.messaging.on('message', this.handleIncomingMessage.bind(this));

      // Update UI
      this.updateStatus(`Connected as ${this.peerId} | Press Ctrl+C to exit`);
      this.addSystemMessage(`Welcome to DEMOS P2P Chat (${this.peerId})`);
      this.addSystemMessage('Select a peer from the left panel to start chatting');

      // Simulate peer discovery (in a real app, this would come from the P2P service)
      setInterval(() => {
        const fakePeers = [
          '12D3KooW... (online)',
          '12D3KooA... (online)',
          '12D3KooB... (away)'
        ];
        this.updatePeerList(fakePeers);
      }, 5000);

      // Focus the input
      this.input.focus();
      this.screen.render();
    } catch (error) {
      this.updateStatus(`Error: ${error.message}`);
      await this.cleanup();
    }
  }

  private handleIncomingMessage(msg: any) {
    if (msg.data && msg.data.text) {
      const message: Message = {
        id: msg.id || Date.now().toString(),
        sender: msg.sender,
        text: msg.data.text,
        timestamp: msg.data.timestamp || Date.now(),
        type: 'incoming'
      };

      this.messages.push(message);
      
      // If this is from the currently selected peer, update the UI
      if (this.selectedPeer === msg.sender) {
        this.updateMessageList();
      } else {
        // Otherwise, notify the user
        this.addSystemMessage(`New message from ${msg.sender.substring(0, 8)}...`);
      }
    }
  }

  public async cleanup() {
    if (this.isExiting) return;
    this.isExiting = true;
    
    try {
      this.updateStatus('Disconnecting...');
      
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
const app = new EnhancedChatUI();
app.start().catch(console.error);
