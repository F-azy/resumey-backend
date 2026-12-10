// Sends transactional email through Brevo (https://www.brevo.com). Until the domain is bought, verify one sender
// address in Brevo and put it in MAIL_FROM; later switch MAIL_FROM to an address on your own domain.
const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

export const emailConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

export async function sendEmail({ to, subject, html }) {
  if (!emailConfigured()) {
    console.warn('Email is not configured (BREVO_API_KEY and MAIL_FROM), so no email was sent');
    return false;
  }
  try {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: process.env.MAIL_FROM_NAME || 'Ease Resume', email: process.env.MAIL_FROM },
        to: [{ email: to }],
        subject,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      console.error('Brevo rejected an email:', res.status, (await res.text()).slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    console.error('Brevo request failed:', err.message);
    return false;
  }
}

export function serviceBackEmail() {
  const base = (process.env.APP_URL || process.env.CLIENT_URL || '').replace(/\/$/, '');
  const link = base ? `${base}/builder` : '';
  return {
    subject: 'Ease Resume is back. Create your resume',
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#111">
  <h2 style="margin:0 0 12px">We're back</h2>
  <p>Thanks for waiting. Ease Resume can create your resume from your existing one again.</p>
  ${link ? `<p><a href="${link}" style="display:inline-block;background:#111;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">Create my resume</a></p>` : ''}
  <p style="color:#666;font-size:13px">You are getting this one email because you asked us to let you know.</p>
</div>`,
  };
}

export function verificationEmail(code, minutes = 10) {
  return {
    subject: 'Your Ease Resume verification code',
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#111">
  <h2 style="margin:0 0 12px">Confirm your new email</h2>
  <p>Enter this code in Ease Resume to confirm this address:</p>
  <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${code}</p>
  <p style="color:#666;font-size:13px">The code expires in ${minutes} minutes. If you did not ask for this, you can ignore this email.</p>
</div>`,
  };
}