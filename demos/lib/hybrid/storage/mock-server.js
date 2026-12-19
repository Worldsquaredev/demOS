// Simple mock server for testing the RemoteServerAdapter
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');

class MockServer {
  constructor(port = 3000) {
    this.app = express();
    this.port = port;
    this.server = null;
    
    // In-memory stores
    this.objects = new Map(); // Map<namespace, Map<cid, object>>
    this.statuses = new Map(); // Map<namespace, Map<key, value>>
    
    this.setupMiddleware();
    this.setupRoutes();
  }
  
  setupMiddleware() {
    this.app.use(cors());
    this.app.use(bodyParser.json());
    
    // Logging middleware
    this.app.use((req, res, next) => {
      console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`, 
        req.method !== 'GET' ? req.body : '');
      next();
    });
    
    // Namespace middleware
    this.app.use((req, res, next) => {
      const namespace = req.headers['x-namespace'] || 'default';
      req.namespace = namespace;
      
      // Initialize namespaces if they don't exist
      if (!this.objects.has(namespace)) {
        this.objects.set(namespace, new Map());
      }
      if (!this.statuses.has(namespace)) {
        this.statuses.set(namespace, new Map());
      }
      
      next();
    });
  }
  
  setupRoutes() {
    // Get object by CID
    this.app.get('/objects/:cid', (req, res) => {
      const { cid } = req.params;
      const namespace = this.objects.get(req.namespace);
      
      if (!namespace.has(cid)) {
        return res.status(404).json({ error: 'Not found' });
      }
      
      res.json(namespace.get(cid));
    });
    
    // Query objects
    this.app.get('/objects', (req, res) => {
      const { type, authorId } = req.query;
      const namespace = this.objects.get(req.namespace);
      
      let results = Array.from(namespace.values());
      
      if (type) {
        results = results.filter(obj => obj.type === type);
      }
      
      if (authorId) {
        results = results.filter(obj => obj.authorId === authorId);
      }
      
      res.json(results);
    });
    
    // Store object
    this.app.put('/objects/:cid', (req, res) => {
      const { cid } = req.params;
      const object = req.body;
      const namespace = this.objects.get(req.namespace);
      
      namespace.set(cid, object);
      res.json({ cid, status: 'success' });
    });
    
    // Delete object
    this.app.delete('/objects/:cid', (req, res) => {
      const { cid } = req.params;
      const namespace = this.objects.get(req.namespace);
      
      if (!namespace.has(cid)) {
        return res.status(404).json({ error: 'Not found' });
      }
      
      namespace.delete(cid);
      res.json({ cid, status: 'deleted' });
    });
    
    // Delete all objects in namespace
    this.app.delete('/objects', (req, res) => {
      const namespace = this.objects.get(req.namespace);
      namespace.clear();
      res.json({ status: 'cleared' });
    });
    
    // Get status
    this.app.get('/status/:key', (req, res) => {
      const { key } = req.params;
      const namespace = this.statuses.get(req.namespace);
      
      if (!namespace.has(key)) {
        return res.status(404).json({ error: 'Not found' });
      }
      
      res.json(namespace.get(key));
    });
    
    // Set status
    this.app.put('/status/:key', (req, res) => {
      const { key } = req.params;
      const { value } = req.body;
      const namespace = this.statuses.get(req.namespace);
      
      namespace.set(key, value);
      res.json({ key, status: 'updated' });
    });
    
    // Health check
    this.app.get('/health', (req, res) => {
      res.json({ status: 'ok', timestamp: new Date().toISOString() });
    });
  }
  
  start() {
    return new Promise((resolve) => {
      this.server = this.app.listen(this.port, () => {
        console.log(`Mock server running at http://localhost:${this.port}`);
        resolve();
      });
    });
  }
  
  stop() {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          console.log('Mock server stopped');
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
  
  // Clear all data (for testing)
  clear() {
    this.objects.clear();
    this.statuses.clear();
  }
}

// If run directly, start the server
if (require.main === module) {
  const port = process.env.PORT || 3000;
  const server = new MockServer(port);
  
  server.start().then(() => {
    console.log('Press Ctrl+C to stop the server');
  });
  
  // Handle shutdown
  process.on('SIGINT', async () => {
    console.log('\nShutting down server...');
    await server.stop();
    process.exit(0);
  });
}

module.exports = MockServer;
