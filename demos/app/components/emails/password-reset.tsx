import * as React from 'react';

interface PasswordResetProps {
  resetUrl: string;
  name: string;
  supportEmail: string;
}

export function PasswordReset({ resetUrl, name, supportEmail }: PasswordResetProps) {
  return (
    <div style={containerStyle}>
      <div style={contentStyle}>
        <h1 style={headingStyle}>Reset Your Password</h1>
        <p style={textStyle}>
          Hi {name}, we received a request to reset your demOS account password. You can reset your password by clicking the button below:
        </p>
        <a href={resetUrl} style={buttonStyle}>
          Reset Password
        </a>
        <p style={textStyle}>
          Or copy and paste this link into your browser:
          <br />
          <a href={resetUrl} style={linkStyle}>
            {resetUrl}
          </a>
        </p>
        <p style={textStyle}>
          This link will expire in 1 hour for security reasons.
        </p>
        <p style={textStyle}>
          If you didn't request this, please ignore this email or contact support at{' '}
          <a href={`mailto:${supportEmail}`} style={linkStyle}>
            {supportEmail}
          </a>{' '}
          if you have questions.
        </p>
      </div>
    </div>
  );
}

// Reuse the same styles from email-verification.tsx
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
