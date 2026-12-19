import * as React from 'react';

interface SubmissionConfirmationProps {
  submission: {
    type?: string;
    document?: { title?: string };
  };
  documentUrl?: string;
  recipients?: Array<{ name: string; email: string }>;
}

export function SubmissionConfirmation({ submission, documentUrl }: SubmissionConfirmationProps) {
  const title = submission?.document?.title || 'Untitled';
  const type = submission?.type || 'submission';

  return (
    <div style={containerStyle}>
      <div style={contentStyle}>
        <h1 style={headingStyle}>Submission Received</h1>
        <p style={textStyle}>
          Your {type.toLowerCase()} submission <strong>{title}</strong> has been received and is
          awaiting review.
        </p>
        {documentUrl && (
          <p style={textStyle}>
            <a href={documentUrl} style={buttonStyle}>
              View Submission
            </a>
          </p>
        )}
        <p style={textStyle}>You will be notified when the review status changes.</p>
      </div>
    </div>
  );
}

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
