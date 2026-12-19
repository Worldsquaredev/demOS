import React from 'react';
import Link from 'next/link';
import { APP_NAME } from '@socra/shared';
import { Button } from '@socra/ui';
import './styles.css';

interface HeaderProps {
  isAuthenticated?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ isAuthenticated = false }) => {
  return (
    <header className="header">
      <div className="container header-container">
        <div className="logo-container">
          <Link href="/" className="logo-link">
            <img src="/logo-bw.png" alt={`${APP_NAME} Logo`} className="logo" />
            <span className="app-name">{APP_NAME}</span>
          </Link>
        </div>
        
        <nav className="nav">
          <ul className="nav-list">
            <li className="nav-item">
              <Link href="/" className="nav-link">Home</Link>
            </li>
            <li className="nav-item">
              <Link href="/about" className="nav-link">About</Link>
            </li>
            <li className="nav-item">
              <Link href="/features" className="nav-link">Features</Link>
            </li>
          </ul>
        </nav>
        
        <div className="auth-buttons">
          {isAuthenticated ? (
            <Link href="/dashboard">
              <Button variant="outline" size="small">Dashboard</Button>
            </Link>
          ) : (
            <>
              <Link href="/auth/login">
                <Button variant="text" size="small">Sign In</Button>
              </Link>
              <Link href="/auth/register">
                <Button variant="primary" size="small">Sign Up</Button>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
