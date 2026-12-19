import { Typography, Card } from '@socra/ui';
import { APP_NAME } from '@socra/shared';

export default function FeaturesPage() {
  return (
    <div className="container">
      <div className="page-content">
        <Typography variant="h1" align="center">{APP_NAME} Features</Typography>
        <Typography variant="body1" align="center" className="features-intro">
          Discover what makes {APP_NAME} the next generation of social platforms
        </Typography>
        
        <div className="features-grid">
          <Card className="feature-card">
            <Typography variant="h3">Decentralized Architecture</Typography>
            <Typography variant="body1">
              Built on blockchain technology, {APP_NAME} ensures that your data is stored across a distributed network rather than on centralized servers. This means no single entity controls your information or can censor your content.
            </Typography>
          </Card>
          
          <Card className="feature-card">
            <Typography variant="h3">End-to-End Encryption</Typography>
            <Typography variant="body1">
              All messages and content shared on {APP_NAME} are encrypted end-to-end, ensuring that only the intended recipients can access your communications. Your privacy is our priority.
            </Typography>
          </Card>
          
          <Card className="feature-card">
            <Typography variant="h3">Cross-Platform Experience</Typography>
            <Typography variant="body1">
              Access {APP_NAME} seamlessly across web, mobile, and desktop applications. Your experience and data synchronize perfectly no matter which device you're using.
            </Typography>
          </Card>
          
          <Card className="feature-card">
            <Typography variant="h3">Data Ownership</Typography>
            <Typography variant="body1">
              Unlike traditional social networks, {APP_NAME} gives you complete ownership of your data. You decide what to share, with whom, and for how long. You can revoke access to your content at any time.
            </Typography>
          </Card>
          
          <Card className="feature-card">
            <Typography variant="h3">Token Economy</Typography>
            <Typography variant="body1">
              Participate in our unique token economy where you can earn rewards for creating valuable content and contributing to the community. Your participation directly benefits the ecosystem.
            </Typography>
          </Card>
          
          <Card className="feature-card">
            <Typography variant="h3">Developer-Friendly</Typography>
            <Typography variant="body1">
              {APP_NAME} provides robust APIs and developer tools, making it easy to build applications and integrations on top of our platform. Join our developer community and help shape the future of social networking.
            </Typography>
          </Card>
        </div>
      </div>
    </div>
  );
}
