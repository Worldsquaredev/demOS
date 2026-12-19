import { Resend } from 'resend';
import { EmailVerification } from '@/components/emails/email-verification';
import { PasswordReset } from '@/components/emails/password-reset';

// @react-email/render bundles its own React and must be resolved at runtime,
// not bundled into the Next.js server build.
const renderEmail = async (element: any) => {
  const { render } = await import(/* webpackIgnore: true */ '@react-email/render');
  return render(element);
};

let resend: Resend | null = null;
function getResend() {
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY);
  return resend;
}

// In development (no RESEND_API_KEY) the link is logged server-side instead
// of being emailed — no external service is contacted.
function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
}

export async function sendVerificationEmail(email: string, token: string, name: string) {
  const verificationUrl = `${appUrl()}/api/auth/verify-email?token=${token}`;

  if (!process.env.RESEND_API_KEY) {
    console.log(`[dev mailer] Email verification link for ${email}: ${verificationUrl}`);
    return { success: true };
  }

  const emailHtml = await renderEmail(EmailVerification({
    verificationUrl, 
    name: name || 'there' 
  }));

  try {
    await getResend().emails.send({
      from: 'demOS <noreply@demOS.app>',
      to: email,
      subject: 'Verify your email address',
      html: emailHtml,
    });
    return { success: true };
  } catch (error) {
    console.error('Error sending verification email:', error);
    return { success: false, error };
  }
}

export async function sendPasswordResetEmail(email: string, token: string, name: string) {
  const resetUrl = `${appUrl()}/api/auth/reset-password?token=${token}`;

  if (!process.env.RESEND_API_KEY) {
    console.log(`[dev mailer] Password reset link for ${email}: ${resetUrl}`);
    return { success: true };
  }
  
  const emailHtml = await renderEmail(PasswordReset({
    resetUrl, 
    name: name || 'there',
    supportEmail: 'support@demOS.app'
  }));

  try {
    await getResend().emails.send({
      from: 'demOS <noreply@demOS.app>',
      to: email,
      subject: 'Reset your password',
      html: emailHtml,
    });
    return { success: true };
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return { success: false, error };
  }
}
