#!/usr/bin/env node
import { CoreP2PService } from '../lib/hybrid/p2p/CoreP2PService'
import { createEd25519PeerId } from '@libp2p/peer-id-factory'
import readline from 'readline'
import { TextEncoder, TextDecoder } from 'util'

async function main() {
  console.log('Starting DEMOS P2P CLI...')

  // Create a new P2P service instance
  const service = new CoreP2PService({
    listenAddresses: ['/ip4/0.0.0.0/tcp/0/ws'],
    bootstrapPeers: []
  })

  // Start the service
  await service.start()

  // Setup readline interface
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'p2p> '
  })

  // Print help message
  function printHelp() {
    console.log('\nAvailable commands:')
    console.log('  help                 - Show this help message')
    console.log('  peers               - List connected peers')
    console.log('  connect <multiaddr> - Connect to a peer')
    console.log('  subscribe <topic>   - Subscribe to a topic')
    console.log('  publish <topic> <message> - Publish a message to a topic')
    console.log('  exit                - Exit the CLI')
    console.log('')
  }

  // Handle commands
  rl.on('line', async (line) => {
    const [command, ...args] = line.trim().split(' ')

    switch (command) {
      case 'help':
        printHelp()
        break

      case 'peers':
        const peers = service.getConnectedPeers()
        console.log('\nConnected peers:')
        peers.forEach((peer, i) => console.log(`  ${i + 1}. ${peer}`))
        console.log('')
        break

      case 'connect':
        if (args.length < 1) {
          console.log('Error: Please provide a multiaddress to connect to')
          break
        }
        try {
          await service.connectToPeer(args[0])
          console.log(`Connected to ${args[0]}`)
        } catch (error) {
          console.error('Failed to connect to peer:', error)
        }
        break

      case 'subscribe':
        if (args.length < 1) {
          console.log('Error: Please provide a topic to subscribe to')
          break
        }
        const topic = args[0]
        await service.subscribe(topic, (data, from, topic) => {
          console.log(`\n[${topic}] Message from ${from}: ${new TextDecoder().decode(data)}`)
          rl.prompt(true)
        }, { includeFrom: true, includeTopic: true })
        console.log(`Subscribed to topic: ${topic}`)
        break

      case 'publish':
        if (args.length < 2) {
          console.log('Error: Please provide a topic and message')
          break
        }
        const [pubTopic, ...messageParts] = args
        const message = messageParts.join(' ')
        try {
          await service.publish(pubTopic, new TextEncoder().encode(message))
          console.log(`Published to ${pubTopic}: ${message}`)
        } catch (error) {
          console.error('Failed to publish message:', error)
        }
        break

      case 'exit':
        console.log('Exiting...')
        await service.stop()
        process.exit(0)

      default:
        console.log(`Unknown command: ${command}`)
        console.log('Type "help" for a list of commands')
    }

    rl.prompt()
  })

  // Handle Ctrl+C
  rl.on('SIGINT', async () => {
    console.log('\nShutting down...')
    await service.stop()
    process.exit(0)
  })

  // Initial prompt
  console.log('Type "help" for a list of commands\n')
  rl.prompt()
}

main().catch(console.error)
