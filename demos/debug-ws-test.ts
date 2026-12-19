// Simple test to verify WebSocket connectivity
console.log('Starting WebSocket test...');

// Try to create a WebSocket connection to a public echo server
const ws = new WebSocket('wss://ws.postman-echo.com/raw');

ws.onopen = () => {
  console.log('✅ WebSocket connection established');
  ws.send('Hello, WebSocket!');
};

ws.onmessage = (event) => {
  console.log('📨 Received message:', event.data);
  ws.close();
};

ws.onerror = (error) => {
  console.error('❌ WebSocket error:', error);
};

ws.onclose = () => {
  console.log('🔌 WebSocket connection closed');
};
