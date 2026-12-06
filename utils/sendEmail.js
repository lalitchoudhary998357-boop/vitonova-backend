import nodemailer from 'nodemailer';

export const isEmailDeliveryEnabled = () => {
  return Boolean(
    process.env.EMAIL_WEBHOOK_URL ||
    process.env.BREVO_API_KEY ||
    process.env.RESEND_API_KEY ||
    process.env.USE_SMTP === 'true'
  );
};

export const sendEmail = async (options) => {
  // 1. Google Apps Script Gmail Webhook (sends directly from your Gmail over HTTPS, works on Render free tier)
  if (process.env.EMAIL_WEBHOOK_URL) {
    const response = await fetch(process.env.EMAIL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: options.email,
        subject: options.subject,
        html: options.message,
        secret: process.env.EMAIL_WEBHOOK_SECRET || ''
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Gmail webhook failed: ${errBody}`);
    }
    return { sent: true, mode: 'webhook' };
  }

  // 2. Brevo HTTPS API (300 free emails/day to any recipient, no custom domain required)
  if (process.env.BREVO_API_KEY) {
    const senderEmail = process.env.BREVO_FROM || process.env.EMAIL_USER;
    if (!senderEmail) {
      throw new Error('BREVO_FROM or EMAIL_USER must be set when using BREVO_API_KEY');
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        sender: { name: 'Vitonova', email: senderEmail },
        to: [{ email: options.email }],
        subject: options.subject,
        htmlContent: options.message
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Brevo email failed: ${errBody}`);
    }
    return { sent: true, mode: 'brevo' };
  }

  // 3. Resend HTTPS API (note: onboarding@resend.dev only sends to your own Resend account email without a verified domain)
  if (process.env.RESEND_API_KEY) {
    const fromAddress = process.env.RESEND_FROM || 'Vitonova <onboarding@resend.dev>';
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [options.email],
        subject: options.subject,
        html: options.message
      })
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Resend email failed: ${errBody}`);
    }
    return { sent: true, mode: 'resend' };
  }

  // 4. Optional SMTP fallback (only when Render SMTP is unlocked / verified)
  if (process.env.USE_SMTP === 'true') {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      connectionTimeout: 8000,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });

    await transporter.sendMail({
      from: `Vitonova <${process.env.EMAIL_USER}>`,
      to: options.email,
      subject: options.subject,
      html: options.message
    });
    return { sent: true, mode: 'smtp' };
  }

  return { sent: false, mode: 'dev' };
};
