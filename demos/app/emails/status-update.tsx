import * as React from 'react';

interface StatusUpdateProps {
  submission: {
    type?: string;
    document?: { title?: string };
  };
  status: string;
  notes?: string;
  reviewer?: string;
}

export function StatusUpdate({ submission, status, notes, reviewer }: StatusUpdateProps) {
  const title = submission?.document?.title || 'Untitled';
  const readableStatus = status.toLowerCase().replace(/_/g, ' ');

  return (
    <div style={containerStyle}>
      <div style={contentStyle}>
        <h1 style={headingStyle}>Submission Status Update</h1>
        <p style={textStyle}>
          Your submission <strong>{title}</strong> has been {readableStatus}
          {reviewer ? ` by ${reviewer}` : ''}.
        </p>
        {notes && (
          <div style={notesStyle}>
            <strong>Reviewer notes:</strong>
            <p style={textStyle}>{notes}</p>
          </div>
        )}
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

const notesStyle = {
  backgroundColor: '#f7fafc',
  borderLeft: '4px solid #4f46e5',
  padding: '15px',
  margin: '15px 0',
};
