import React, { useState, useEffect } from 'react';
import { APP_NAME } from '@socra/shared';
import './App.css';

// Import wallet authentication components
// Note: These imports will be resolved at runtime through dynamic imports
// in the useWalletAuth hook based on the platform detection
const DesktopWalletAuthButton = React.lazy(() => import('../../demos/app/components/auth/desktop/DesktopWalletAuthButton'));
const DesktopWalletAuthTester = React.lazy(() => import('../../demos/app/components/auth/desktop/DesktopWalletAuthTester'));

function App() {
  const [count, setCount] = useState(0);
  const [showAuthTester, setShowAuthTester] = useState(false);

  return (
    <div className="container">
      <h1>{APP_NAME} Desktop</h1>
      
      <div className="wallet-auth-section">
        <h2>Wallet Authentication</h2>
        <React.Suspense fallback={<div>Loading wallet components...</div>}>
          <DesktopWalletAuthButton 
            onConnect={(address) => console.log('Connected to wallet:', address)}
            onAuthenticate={(address) => console.log('Authenticated with wallet:', address)}
            onDisconnect={() => console.log('Disconnected from wallet')}
          />
          
          <button 
            className="auth-tester-toggle" 
            onClick={() => setShowAuthTester(!showAuthTester)}
          >
            {showAuthTester ? 'Hide' : 'Show'} Auth Tester
          </button>
          
          {showAuthTester && <DesktopWalletAuthTester />}
        </React.Suspense>
      </div>
      
      <div className="card">
        <button onClick={() => setCount((count) => count + 1)}>
          Count is {count}
        </button>
        <p>
          Welcome to the {APP_NAME} desktop application built with Tauri and React.
        </p>
      </div>
    </div>
  );
}

export default App;
