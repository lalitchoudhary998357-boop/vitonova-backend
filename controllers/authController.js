import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { sendEmail, isEmailDeliveryEnabled } from '../utils/sendEmail.js';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '30d' });
};

// Generate 6 digit OTP (real random OTP when email delivery is enabled, static dev fallback otherwise)
const generateOTP = () => {
  if (isEmailDeliveryEnabled()) {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }
  return '123456';
};

// Register new user (Sends OTP, does NOT return auth token yet)
export const registerUser = async (req, res) => {
  try {
    const { name, email, password, role, licenseNumber } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long' });
    }

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const otp = generateOTP();
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000);

    const user = await User.create({
      name,
      email,
      password,
      role,
      licenseNumber: role === 'store' ? licenseNumber : undefined,
      isVerified: false,
      otp,
      otpExpires,
      otpLastSentAt: new Date()
    });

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
      // Roll back user OTP email error cleanly? Keep user unverified so they can resend, or inform them
      res.status(500).json({ message: 'Error sending verification email. Please try Resend OTP.' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Verify OTP
export const verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.isVerified) {
      return res.status(400).json({ message: 'User is already verified' });
    }

    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    if (new Date() > user.otpExpires) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    user.isVerified = true;
    user.otp = undefined;
    user.otpExpires = undefined;
    user.otpLastSentAt = undefined;
    await user.save();

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      profilePic: user.profilePic,
      token: generateToken(user._id)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Resend OTP (with 60s cooldown)
export const resendOTP = async (req, res) => {
  try {
    const { email, purpose } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (purpose !== 'reset' && user.isVerified) {
      return res.status(400).json({ message: 'User is already verified' });
    }

    if (user.otpLastSentAt && Date.now() - new Date(user.otpLastSentAt).getTime() < 60 * 1000) {
      const waitSec = Math.ceil((60 * 1000 - (Date.now() - new Date(user.otpLastSentAt).getTime())) / 1000);
      return res.status(429).json({ message: `Please wait ${waitSec}s before requesting another OTP.` });
    }

    const otp = generateOTP();
    user.otp = otp;
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    user.otpLastSentAt = new Date();
    await user.save();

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

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isVerified) {
      const otp = generateOTP();
      user.otp = otp;
      user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
      user.otpLastSentAt = new Date();
      await user.save();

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

    if (await user.matchPassword(password)) {
      res.json({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profilePic: user.profilePic,
        token: generateToken(user._id)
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
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User with that email does not exist' });
    }

    const otp = generateOTP();
    user.otp = otp;
    user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
    user.otpLastSentAt = new Date();
    await user.save();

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

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long' });
    }

    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    if (new Date() > user.otpExpires) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    user.password = newPassword;
    user.otp = undefined;
    user.otpExpires = undefined;
    user.otpLastSentAt = undefined;
    await user.save();

    res.json({ message: 'Password has been reset successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
