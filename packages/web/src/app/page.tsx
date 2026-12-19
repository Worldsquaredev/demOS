import { APP_NAME } from '@socra/shared';
import { Button, Typography } from '@socra/ui';
import Link from 'next/link';
import '@/styles/home.css';

export default function Home() {
  return (
    <div className="container">
      <div className="hero">
        <img src="/logo-color.png" alt={`${APP_NAME} Logo`} className="logo" />
        <Typography variant="h1" align="center">{APP_NAME}</Typography>
        <Typography variant="body1" align="center">
          A decentralized social platform for the future
        </Typography>
        <div className="button-group">
          <Link href="/auth/register">
            <Button variant="primary" size="large">Get Started</Button>
          </Link>
          <Link href="/features">
            <Button variant="outline" size="large">Learn More</Button>
          </Link>
        </div>
      </div>
      
      <div className="features">
        <Typography variant="h2" align="center">Features</Typography>
        <div className="feature-grid">
          <div className="feature-card">
            <Typography variant="h4">Decentralized</Typography>
            <Typography variant="body2">
              Built on blockchain technology for true ownership and control of your data.
            </Typography>
          </div>
          <div className="feature-card">
            <Typography variant="h4">Secure</Typography>
            <Typography variant="body2">
              End-to-end encryption and advanced security protocols protect your information.
            </Typography>
          </div>
          <div className="feature-card">
            <Typography variant="h4">Cross-Platform</Typography>
            <Typography variant="body2">
              Available on web, mobile, and desktop for a seamless experience everywhere.
            </Typography>
          </div>
        </div>
      </div>
    </div>
  );
}
