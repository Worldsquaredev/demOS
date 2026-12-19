import { EmailNotificationOptions } from '@/types/submission';
import nodemailer from 'nodemailer';
import { render } from '@react-email/render';
import { SubmissionConfirmation } from '@/emails/submission-confirmation';
import { StatusUpdate } from '@/emails/status-update';
import { ReviewRequest } from '@/emails/review-request';
import { RevisionRequest } from '@/emails/revision-request';

// Create a test account for development
const createTestAccount = async () => {
  if (process.env.NODE_ENV === 'development') {
    const testAccount = await nodemailer.createTestAccount();
    return {
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    };
  }
  return null;
};

// Create transporter
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.example.com',
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: process.env.SMTP_SECURE === 'true',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASSWORD,
  },
});

// Initialize test account in development
if (process.env.NODE_ENV === 'development') {
  createTestAccount().then((testConfig) => {
    if (testConfig) {
      transporter.close();
      Object.assign(transporter, nodemailer.createTransport(testConfig));
    }
  });
}

// Email templates
const getEmailComponent = (template: string, context: any) => {
  switch (template) {
    case 'submission-confirmation':
      return <SubmissionConfirmation {...context} />;
    case 'status-update':
      return <StatusUpdate {...context} />;
    case 'review-request':
      return <ReviewRequest {...context} />;
    case 'revision-request':
      return <RevisionRequest {...context} />;
    default:
      throw new Error(`Unknown email template: ${template}`);
  }
};

export async function sendEmail(options: EmailNotificationOptions) {
  try {
    // Get the email component
    const emailComponent = getEmailComponent(options.template, options.context);
    
    // Render email to HTML
    const html = await render(emailComponent);
    
    // Prepare email options
    const mailOptions = {
      from: process.env.SMTP_FROM || 'noreply@example.com',
      to: Array.isArray(options.to) ? options.to.join(', ') : options.to,
      cc: options.cc ? (Array.isArray(options.cc) ? options.cc.join(', ') : options.cc) : undefined,
      bcc: options.bcc ? (Array.isArray(options.bcc) ? options.bcc.join(', ') : options.bcc) : undefined,
      subject: options.subject,
      html,
      attachments: options.attachments,
    };

    // Send email
    const info = await transporter.sendMail(mailOptions);
    
    // Log in development
    if (process.env.NODE_ENV === 'development') {
      console.log('Preview URL: %s', nodemailer.getTestMessageUrl(info));
    }
    
    return info;
  } catch (error) {
    console.error('Failed to send email:', error);
    throw error;
  }
}

// Helper function to send submission confirmation
export async function sendSubmissionConfirmation(
  submission: any,
  recipients: Array<{ name: string; email: string }>,
  documentUrl?: string
) {
  return sendEmail({
    to: recipients.map((r) => r.email),
    subject: `New ${submission.type} Submission: ${submission.document?.title || 'Untitled'}`,
    template: 'submission-confirmation',
    context: {
      submission,
      documentUrl,
      recipients,
    },
  });
}

// Helper function to send status update
export async function sendStatusUpdate(
  submission: any,
  status: string,
  notes?: string,
  reviewer?: string
) {
  // Prisma removed: submitter lookup must be migrated to HybridStorage profiles.
  // Until then, return null rather than sending to an unknown recipient.
  const submitter = null as { email?: string; name?: string } | null;

  if (!submitter?.email) return null;

  return sendEmail({
    to: submitter.email,
    subject: `Your submission has been ${status.toLowerCase().replace('_', ' ')}`,
    template: 'status-update',
    context: {
      submission,
      status,
      notes,
      reviewer,
    },
  });
}

// Helper function to send review request
export async function sendReviewRequest(
  submission: any,
  reviewers: Array<{ name: string; email: string }>,
  dueDate?: Date
) {
  return sendEmail({
    to: reviewers.map((r) => r.email),
    subject: `Review Request: ${submission.document?.title || 'Untitled'}`,
    template: 'review-request',
    context: {
      submission,
      dueDate,
      reviewUrl: `${process.env.NEXTAUTH_URL}/submissions/${submission.id}/review`,
    },
  });
}

// Helper function to send revision request
export async function sendRevisionRequest(
  submission: any,
  notes: string,
  reviewer: string
) {
  // Prisma removed: submitter lookup must be migrated to HybridStorage profiles.
  // Until then, return null rather than sending to an unknown recipient.
  const submitter = null as { email?: string; name?: string } | null;

  if (!submitter?.email) return null;

  return sendEmail({
    to: submitter.email,
    subject: 'Revision Requested for Your Submission',
    template: 'revision-request',
    context: {
      submission,
      notes,
      reviewer,
      submissionUrl: `${process.env.NEXTAUTH_URL}/submissions/${submission.id}`,
    },
  });
}
