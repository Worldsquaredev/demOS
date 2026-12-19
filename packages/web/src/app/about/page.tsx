import { Typography } from '@socra/ui';
import { APP_NAME } from '@socra/shared';

export default function AboutPage() {
  return (
    <div className="container">
      <div className="page-content">
        <Typography variant="h1" align="center">About {APP_NAME}</Typography>
        
        <div className="about-section">
          <Typography variant="h2">Our Mission</Typography>
          <Typography variant="body1">
            At {APP_NAME}, our mission is to create a decentralized social platform that puts users in control of their data and online experience. 
            We believe in the power of blockchain technology to revolutionize how people connect, share, and interact online.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Our Story</Typography>
          <Typography variant="body1">
            {APP_NAME} was founded in 2024 by a team of passionate developers and privacy advocates who saw the need for a more 
            transparent and user-centric approach to social networking. What started as a small project has grown into a 
            comprehensive platform that spans web, mobile, and desktop environments.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Our Technology</Typography>
          <Typography variant="body1">
            Built on cutting-edge blockchain technology, {APP_NAME} ensures that your data remains yours. Our platform 
            uses advanced encryption and decentralized storage to provide a secure, private, and censorship-resistant 
            experience. We're constantly innovating to improve performance, security, and user experience.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Join Us</Typography>
          <Typography variant="body1">
            We're building more than just a platform—we're building a community. Whether you're a developer, designer, 
            content creator, or simply someone who cares about digital privacy, there's a place for you in the {APP_NAME} ecosystem.
          </Typography>
        </div>
      </div>
    </div>
  );
}
