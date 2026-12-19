import React from 'react';
import Link from 'next/link';
import { APP_NAME } from '@socra/shared';
import './styles.css';

export const Footer: React.FC = () => {
  const currentYear = new Date().getFullYear();
  
  return (
    <footer className="footer">
      <div className="container footer-container">
        <div className="footer-section">
          <h3 className="footer-heading">About {APP_NAME}</h3>
          <p className="footer-text">
            A decentralized social platform built for the future of online communities.
          </p>
        </div>
        
        <div className="footer-section">
          <h3 className="footer-heading">Quick Links</h3>
          <ul className="footer-links">
            <li><Link href="/" className="footer-link">Home</Link></li>
            <li><Link href="/about" className="footer-link">About</Link></li>
            <li><Link href="/features" className="footer-link">Features</Link></li>
            <li><Link href="/privacy" className="footer-link">Privacy Policy</Link></li>
            <li><Link href="/terms" className="footer-link">Terms of Service</Link></li>
          </ul>
        </div>
        
        <div className="footer-section">
          <h3 className="footer-heading">Connect</h3>
          <ul className="footer-links">
            <li><a href="https://twitter.com" target="_blank" rel="noopener noreferrer" className="footer-link">Twitter</a></li>
            <li><a href="https://github.com" target="_blank" rel="noopener noreferrer" className="footer-link">GitHub</a></li>
            <li><a href="https://discord.com" target="_blank" rel="noopener noreferrer" className="footer-link">Discord</a></li>
          </ul>
        </div>
      </div>
      
      <div className="footer-bottom">
        <div className="container">
          <p className="copyright">© {currentYear} {APP_NAME} contributors. Free software under AGPL-3.0-or-later.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
