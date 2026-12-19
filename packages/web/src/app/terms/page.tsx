import { Typography } from '@socra/ui';
import { APP_NAME } from '@socra/shared';
import '../about/styles.css';

export default function TermsOfServicePage() {
  return (
    <div className="container">
      <div className="page-content">
        <Typography variant="h1" align="center">Terms of Service</Typography>
        <Typography variant="body2" align="center" className="last-updated">
          Last Updated: July 2, 2025
        </Typography>
        
        <div className="about-section">
          <Typography variant="body1">
            Welcome to {APP_NAME}. Please read these Terms of Service ("Terms", "Terms of Service") carefully before using the {APP_NAME} platform operated by {APP_NAME}, Inc. ("us", "we", or "our").
          </Typography>
          <Typography variant="body1">
            Your access to and use of the Service is conditioned on your acceptance of and compliance with these Terms. These Terms apply to all visitors, users, and others who access or use the Service. By accessing or using the Service, you agree to be bound by these Terms. If you disagree with any part of the terms, then you may not access the Service.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Accounts</Typography>
          <Typography variant="body1">
            When you create an account with us, you must provide information that is accurate, complete, and current at all times. Failure to do so constitutes a breach of the Terms, which may result in immediate termination of your account on our Service.
          </Typography>
          <Typography variant="body1">
            You are responsible for safeguarding the password that you use to access the Service and for any activities or actions under your password, whether your password is with our Service or a third-party service.
          </Typography>
          <Typography variant="body1">
            You agree not to disclose your password to any third party. You must notify us immediately upon becoming aware of any breach of security or unauthorized use of your account.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Content</Typography>
          <Typography variant="body1">
            Our Service allows you to post, link, store, share and otherwise make available certain information, text, graphics, videos, or other material ("Content"). You are responsible for the Content that you post on or through the Service, including its legality, reliability, and appropriateness.
          </Typography>
          <Typography variant="body1">
            By posting Content on or through the Service, you represent and warrant that: (i) the Content is yours (you own it) or you have the right to use it and grant us the rights and license as provided in these Terms, and (ii) the posting of your Content on or through the Service does not violate the privacy rights, publicity rights, copyrights, contract rights or any other rights of any person.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Intellectual Property</Typography>
          <Typography variant="body1">
            The Service and its original content (excluding Content provided by users), features, and functionality are and will remain the exclusive property of {APP_NAME}, Inc. and its licensors. The Service is protected by copyright, trademark, and other laws of both the United States and foreign countries. Our trademarks and trade dress may not be used in connection with any product or service without the prior written consent of {APP_NAME}, Inc.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Termination</Typography>
          <Typography variant="body1">
            We may terminate or suspend your account immediately, without prior notice or liability, for any reason whatsoever, including without limitation if you breach the Terms.
          </Typography>
          <Typography variant="body1">
            Upon termination, your right to use the Service will immediately cease. If you wish to terminate your account, you may simply discontinue using the Service.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Governing Law</Typography>
          <Typography variant="body1">
            These Terms shall be governed and construed in accordance with the laws of the State of California, United States, without regard to its conflict of law provisions.
          </Typography>
          <Typography variant="body1">
            Our failure to enforce any right or provision of these Terms will not be considered a waiver of those rights. If any provision of these Terms is held to be invalid or unenforceable by a court, the remaining provisions of these Terms will remain in effect. These Terms constitute the entire agreement between us regarding our Service, and supersede and replace any prior agreements we might have between us regarding the Service.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Changes</Typography>
          <Typography variant="body1">
            We reserve the right, at our sole discretion, to modify or replace these Terms at any time. If a revision is material, we will try to provide at least 30 days' notice prior to any new terms taking effect. What constitutes a material change will be determined at our sole discretion.
          </Typography>
          <Typography variant="body1">
            By continuing to access or use our Service after those revisions become effective, you agree to be bound by the revised terms. If you do not agree to the new terms, please stop using the Service.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Contact Us</Typography>
          <Typography variant="body1">
            If you have any questions about these Terms, please contact us at:
          </Typography>
          <Typography variant="body1" className="contact-info">
            {APP_NAME}, Inc.<br />
            123 Terms Way<br />
            San Francisco, CA 94105<br />
            terms@socra.com
          </Typography>
        </div>
      </div>
    </div>
  );
}
