import { Typography } from '@socra/ui';
import { APP_NAME } from '@socra/shared';
import '../about/styles.css';

export default function PrivacyPolicyPage() {
  return (
    <div className="container">
      <div className="page-content">
        <Typography variant="h1" align="center">Privacy Policy</Typography>
        <Typography variant="body2" align="center" className="last-updated">
          Last Updated: July 2, 2025
        </Typography>
        
        <div className="about-section">
          <Typography variant="body1">
            At {APP_NAME}, we take your privacy seriously. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our platform. Please read this privacy policy carefully. If you do not agree with the terms of this privacy policy, please do not access the application.
          </Typography>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Information Collection</Typography>
          <Typography variant="body1">
            We may collect information about you in various ways. The information we may collect via the Platform includes:
          </Typography>
          <ul className="policy-list">
            <li>Personal Data: Personally identifiable information, such as your name, email address, and telephone number, that you voluntarily give to us when you register with the Platform or when you choose to participate in various activities related to the Platform.</li>
            <li>Derivative Data: Information our servers automatically collect when you access the Platform, such as your IP address, browser type, operating system, access times, and the pages you have viewed directly before and after accessing the Platform.</li>
            <li>Financial Data: Financial information, such as data related to your payment method (e.g., valid credit card number, card brand, expiration date) that we may collect when you purchase, order, return, exchange, or request information about our services from the Platform.</li>
          </ul>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Use of Your Information</Typography>
          <Typography variant="body1">
            Having accurate information about you permits us to provide you with a smooth, efficient, and customized experience. Specifically, we may use information collected about you via the Platform to:
          </Typography>
          <ul className="policy-list">
            <li>Create and manage your account.</li>
            <li>Compile anonymous statistical data and analysis for use internally or with third parties.</li>
            <li>Email you regarding your account or order.</li>
            <li>Enable user-to-user communications.</li>
            <li>Fulfill and manage purchases, orders, payments, and other transactions related to the Platform.</li>
            <li>Generate a personal profile about you to make future visits to the Platform more personalized.</li>
            <li>Increase the efficiency and operation of the Platform.</li>
            <li>Monitor and analyze usage and trends to improve your experience with the Platform.</li>
            <li>Notify you of updates to the Platform.</li>
            <li>Prevent fraudulent transactions, monitor against theft, and protect against criminal activity.</li>
          </ul>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Disclosure of Your Information</Typography>
          <Typography variant="body1">
            We may share information we have collected about you in certain situations. Your information may be disclosed as follows:
          </Typography>
          <ul className="policy-list">
            <li>By Law or to Protect Rights: If we believe the release of information about you is necessary to respond to legal process, to investigate or remedy potential violations of our policies, or to protect the rights, property, and safety of others, we may share your information as permitted or required by any applicable law, rule, or regulation.</li>
            <li>Third-Party Service Providers: We may share your information with third parties that perform services for us or on our behalf, including payment processing, data analysis, email delivery, hosting services, customer service, and marketing assistance.</li>
            <li>Marketing Communications: With your consent, or with an opportunity for you to withdraw consent, we may share your information with third parties for marketing purposes, as permitted by law.</li>
          </ul>
        </div>
        
        <div className="about-section">
          <Typography variant="h2">Contact Us</Typography>
          <Typography variant="body1">
            If you have questions or comments about this Privacy Policy, please contact us at:
          </Typography>
          <Typography variant="body1" className="contact-info">
            {APP_NAME}, Inc.<br />
            123 Privacy Way<br />
            San Francisco, CA 94105<br />
            privacy@socra.com
          </Typography>
        </div>
      </div>
    </div>
  );
}
