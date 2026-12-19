import * as React from 'react';

interface RevisionRequestProps {
  submission: {
    type?: string;
    document?: { title?: string };
  };
  notes: string;
  reviewer: string;
  submissionUrl: string;
}

export function RevisionRequest({ submission, notes, reviewer, submissionUrl }: RevisionRequestProps) {
  const title = submission?.document?.title || 'Untitled';

  return (
    <div style={containerStyle}>
      <div style={contentStyle}>
        <h1 style={headingStyle}>Revision Requested</h1>
        <p style={textStyle}>
          {reviewer} has requested revisions on your submission <strong>{title}</strong>.
        </p>
        <div style={notesStyle}>
          <strong>Reviewer notes:</strong>
          <p style={textStyle}>{notes}</p>
        </div>
        <a href={submissionUrl} style={buttonStyle}>
          View Submission
        </a>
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
  padding: '0 20px',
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

const notesStyle = {
  backgroundColor: '#f7fafc',
  borderLeft: '4px solid #4f46e5',
  padding: '15px',
  margin: '15px 0',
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
