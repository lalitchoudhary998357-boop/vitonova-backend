import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { sendEmail } from '../utils/sendEmail.js';

const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '30d' });
};

// Generate 6 digit OTP
const generateOTP = () => {
  return '123456'; // Static OTP for development
};

// Register new user (Sends OTP, does NOT return auth token yet)
export const registerUser = async (req, res) => {
  try {
    const { name, email, password, role, licenseNumber } = req.body;

    const userExists = await User.findOne({ email });
    if (userExists) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const otp = generateOTP();
    // OTP expires in 10 minutes
    const otpExpires = new Date(Date.now() + 10 * 60 * 1000); 

    const user = await User.create({
      name,
      email,
      password,
      role,
      licenseNumber: role === 'store' ? licenseNumber : undefined,
      isVerified: false,
      otp,
      otpExpires
    });

    // Send email
    try {
      /* Bypassed for Render Free Tier
      await sendEmail({
        email: user.email,
        subject: 'Vitonova - Verify your email',
        message: `<h1>Email Verification</h1>
                  <p>Welcome to Vitonova!</p>
                  <p>Your verification code is: <strong>${otp}</strong></p>
                  <p>This code expires in 10 minutes.</p>`
      });
      */
      
      res.status(201).json({ 
        message: 'Registration successful. Use OTP 123456 to verify.',
        email: user.email 
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: 'Error sending email. Please try again.' });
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
      return res.status(400).json({ message: 'OTP has expired' });
    }

    // Mark as verified and clear OTP fields
    user.isVerified = true;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      token: generateToken(user._id)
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
      // Re-send OTP automatically
      const otp = generateOTP();
      user.otp = otp;
      user.otpExpires = new Date(Date.now() + 10 * 60 * 1000);
      await user.save();

      /* Bypassed for Render Free Tier
      await sendEmail({
        email: user.email,
        subject: 'Vitonova - Verify your email',
        message: `<p>Your verification code is: <strong>${otp}</strong></p>`
      });
      */

      return res.status(403).json({ message: 'Email not verified. Use OTP 123456 to verify.', email: user.email, requiresVerification: true });
    }

    if (await user.matchPassword(password)) {
      res.json({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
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
    await user.save();

    /* Bypassed for Render Free Tier
    await sendEmail({
      email: user.email,
      subject: 'Vitonova - Password Reset',
      message: `<h1>Password Reset</h1>
                <p>You requested a password reset. Your OTP is: <strong>${otp}</strong></p>
                <p>If you did not request this, please ignore this email.</p>`
    });
    */

    res.json({ message: 'Use OTP 123456 to reset your password.' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Reset Password
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const user = await User.findOne({ email });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    if (new Date() > user.otpExpires) {
      return res.status(400).json({ message: 'OTP has expired' });
    }

    // Update password (pre-save hook will hash it)
    user.password = newPassword;
    user.otp = undefined;
    user.otpExpires = undefined;
    await user.save();

    res.json({ message: 'Password has been reset successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
