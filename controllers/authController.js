import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { query } from '../config/db.js';
import { sendEmail, isEmailDeliveryEnabled } from '../utils/sendEmail.js';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '30d' });
};

const generateOTP = () => {
  if (isEmailDeliveryEnabled()) {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }
  return '123456';
};

// Register new user (or re-issue OTP if user exists but is still unverified)
export const registerUser = async (req, res) => {
  try {
    const { name, email, password, role, licenseNumber } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    const existing = await query('SELECT id, is_verified FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0 && existing.rows[0].is_verified) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    const userRole = role === 'store' ? 'store' : 'individual';

    let user;
    if (existing.rows.length > 0) {
      const { rows } = await query(
        `UPDATE users
         SET name = $1, password = $2, role = $3, license_number = $4, otp = $5, otp_expires = $6, otp_last_sent_at = NOW(), updated_at = NOW()
         WHERE id = $7
         RETURNING id, email`,
        [
          name,
          hashedPassword,
          userRole,
          userRole === 'store' ? licenseNumber || null : null,
          otp,
          otpExpires,
          existing.rows[0].id
        ]
      );
      user = rows[0];
    } else {
      const { rows } = await query(
        `INSERT INTO users (name, email, password, role, license_number, is_verified, otp, otp_expires, otp_last_sent_at)
         VALUES ($1, $2, $3, $4, $5, FALSE, $6, $7, NOW())
         RETURNING id, email`,
        [
          name,
          normalizedEmail,
          hashedPassword,
          userRole,
          userRole === 'store' ? licenseNumber || null : null,
          otp,
          otpExpires
        ]
      );
      user = rows[0];
    }

    try {
      const emailResult = await sendEmail({
        email: user.email,
        subject: 'Vitonova - Verify your email',
        message: `<h1>Email Verification</h1>
                  <p>Welcome to Vitonova!</p>
                  <p>Your verification code is: <strong>${otp}</strong></p>
                  <p>This code expires in 10 minutes.</p>`
      });

      res.status(201).json({
        message: emailResult.sent
          ? 'Registration successful. Check your email for the 6-digit OTP.'
          : 'Registration successful. Use OTP 123456 to verify (email delivery not configured).',
        email: user.email,
        emailSent: emailResult.sent
      });
    } catch (err) {
      console.error('Email delivery error:', err);
      res.status(500).json({ message: `Error sending verification email: ${err.message}` });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Verify OTP
export const verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    const { rows } = await query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.is_verified) {
      return res.status(400).json({ message: 'User is already verified' });
    }

    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    if (new Date() > new Date(user.otp_expires)) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    await query(
      `UPDATE users
       SET is_verified = TRUE, otp = NULL, otp_expires = NULL, otp_last_sent_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [user.id]
    );

    res.json({
      _id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      profilePic: user.profile_pic || '',
      token: generateToken(user.id)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Resend OTP (with 60s cooldown)
export const resendOTP = async (req, res) => {
  try {
    const { email, purpose } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    const { rows } = await query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (purpose !== 'reset' && user.is_verified) {
      return res.status(400).json({ message: 'User is already verified' });
    }

    if (user.otp_last_sent_at && Date.now() - new Date(user.otp_last_sent_at).getTime() < 60 * 1000) {
      const waitSec = Math.ceil((60 * 1000 - (Date.now() - new Date(user.otp_last_sent_at).getTime())) / 1000);
      return res.status(429).json({ message: `Please wait ${waitSec}s before requesting another OTP.` });
    }

    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    await query(
      'UPDATE users SET otp = $1, otp_expires = $2, otp_last_sent_at = NOW(), updated_at = NOW() WHERE id = $3',
      [otp, otpExpires, user.id]
    );

    const emailResult = await sendEmail({
      email: user.email,
      subject: purpose === 'reset' ? 'Vitonova - Password Reset Code' : 'Vitonova - Verify your email',
      message: `<p>Your Vitonova verification code is: <strong>${otp}</strong></p><p>It expires in 10 minutes.</p>`
    });

    res.json({
      message: emailResult.sent
        ? 'A new OTP has been sent to your email.'
        : 'New OTP generated. Use 123456 to verify (email delivery not configured).',
      emailSent: emailResult.sent
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Login user
export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    const { rows } = await query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user = rows[0];

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.is_verified) {
      const otp = generateOTP();
      const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

      await query(
        'UPDATE users SET otp = $1, otp_expires = $2, otp_last_sent_at = NOW(), updated_at = NOW() WHERE id = $3',
        [otp, otpExpires, user.id]
      );

      const emailResult = await sendEmail({
        email: user.email,
        subject: 'Vitonova - Verify your email',
        message: `<p>Your verification code is: <strong>${otp}</strong></p>`
      });

      return res.status(403).json({
        message: emailResult.sent
          ? 'Email not verified. A verification OTP was sent to your email.'
          : 'Email not verified. Use OTP 123456 to verify.',
        email: user.email,
        requiresVerification: true,
        emailSent: emailResult.sent
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (isMatch) {
      res.json({
        _id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        profilePic: user.profile_pic || '',
        token: generateToken(user.id)
      });
    } else {
      res.status(401).json({ message: 'Invalid email or password' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Forgot Password
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    const { rows } = await query('SELECT id, email FROM users WHERE email = $1', [normalizedEmail]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ message: 'User with that email does not exist' });
    }

    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    await query(
      'UPDATE users SET otp = $1, otp_expires = $2, otp_last_sent_at = NOW(), updated_at = NOW() WHERE id = $3',
      [otp, otpExpires, user.id]
    );

    const emailResult = await sendEmail({
      email: user.email,
      subject: 'Vitonova - Password Reset',
      message: `<h1>Password Reset</h1>
                <p>You requested a password reset. Your OTP is: <strong>${otp}</strong></p>
                <p>If you did not request this, please ignore this email.</p>`
    });

    res.json({
      message: emailResult.sent
        ? 'Reset OTP sent to your email.'
        : 'Use OTP 123456 to reset your password.',
      emailSent: emailResult.sent
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Reset Password
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const normalizedEmail = email?.trim().toLowerCase();

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long' });
    }

    const { rows } = await query('SELECT * FROM users WHERE email = $1', [normalizedEmail]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    if (new Date() > new Date(user.otp_expires)) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await query(
      `UPDATE users
       SET password = $1, otp = NULL, otp_expires = NULL, otp_last_sent_at = NULL, updated_at = NOW()
       WHERE id = $2`,
      [hashedPassword, user.id]
    );

    res.json({ message: 'Password has been reset successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
