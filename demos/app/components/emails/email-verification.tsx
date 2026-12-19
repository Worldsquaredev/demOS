import * as React from 'react';

interface EmailVerificationProps {
  verificationUrl: string;
  name: string;
}

export function EmailVerification({ verificationUrl, name }: EmailVerificationProps) {
  return (
    <div style={containerStyle}>
      <div style={contentStyle}>
        <h1 style={headingStyle}>Verify Your Email</h1>
        <p style={textStyle}>
          Hi {name}, thanks for signing up for demOS! Please verify your email address by clicking the button below:
        </p>
        <a href={verificationUrl} style={buttonStyle}>
          Verify Email
        </a>
        <p style={textStyle}>
          Or copy and paste this link into your browser:
          <br />
          <a href={verificationUrl} style={linkStyle}>
            {verificationUrl}
          </a>
        </p>
        <p style={textStyle}>
          If you didn't create an account with demOS, you can safely ignore this email.
        </p>
      </div>
    </div>
  );
}

// Styling
const containerStyle = {
  fontFamily: 'Arial, sans-serif',
  lineHeight: 1.6,
  color: '#333',
  maxWidth: '600px',
  margin: '0 auto',
  padding: '20px',
};

const contentStyle = {
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  padding: '30px',
  boxShadow: '0 2px 10px rgba(0, 0, 0, 0.1)',
};

const headingStyle = {
  color: '#2d3748',
  fontSize: '24px',
  marginBottom: '20px',
};

const textStyle = {
  margin: '15px 0',
  fontSize: '16px',
  color: '#4a5568',
};

const buttonStyle = {
  display: 'inline-block',
  backgroundColor: '#4f46e5',
  color: '#ffffff',
  padding: '12px 24px',
  borderRadius: '6px',
  textDecoration: 'none',
  fontWeight: '600',
  margin: '20px 0',
};

const linkStyle = {
  color: '#4f46e5',
  wordBreak: 'break-all' as const,
};
