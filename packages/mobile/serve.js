const express = require('express');
const path = require('path');
const mime = require('mime-types');
const { createProxyMiddleware } = require('http-proxy-middleware');
const app = express();
const port = 3000;
const expoPort = 19000;

// Set correct MIME types for JavaScript files
mime.types['js'] = 'application/javascript';
mime.types['jsx'] = 'application/javascript';
mime.types['ts'] = 'application/javascript';
mime.types['tsx'] = 'application/javascript';

// Middleware to set correct MIME types for all responses
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  
  // Set appropriate Content-Type for JavaScript files
  if (req.path.endsWith('.js')) {
    res.setHeader('Content-Type', 'application/javascript');
  } else if (req.path.endsWith('.json')) {
    res.setHeader('Content-Type', 'application/json');
  }
  
  next();
});

// Serve our test HTML file
app.get('/test-mime.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'test-mime.html'));
});

// Proxy all other requests to the Expo server
app.use('/', createProxyMiddleware({
  target: `http://localhost:${expoPort}`,
  changeOrigin: true,
  onProxyRes: (proxyRes, req, res) => {
    // Force JavaScript MIME type for JS files
    if (req.path.endsWith('.js')) {
      proxyRes.headers['content-type'] = 'application/javascript';
    }
  },
  logLevel: 'debug'
}));

// Start the server
app.listen(port, () => {
  console.log(`Proxy server running at http://localhost:${port}`);
  console.log(`Proxying requests to Expo server at http://localhost:${expoPort}`);
  console.log(`Test MIME types at http://localhost:${port}/test-mime.html`);
});
