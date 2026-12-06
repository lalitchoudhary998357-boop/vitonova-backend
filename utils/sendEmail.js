import nodemailer from 'nodemailer';

export const isEmailDeliveryEnabled = () => {
  return Boolean(process.env.RESEND_API_KEY || process.env.USE_SMTP === 'true');
};

export const sendEmail = async (options) => {
  // Prefer Resend HTTPS API (works on Render free tier without SMTP port blocks)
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

  // Optional SMTP fallback when explicitly enabled (e.g. verified Render account)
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
