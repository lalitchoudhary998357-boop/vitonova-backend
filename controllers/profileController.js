import bcrypt from 'bcryptjs';
import { query } from '../config/db.js';
import { formatUser } from '../utils/formatters.js';

// Get user profile
export const getUserProfile = async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT id, name, email, role, license_number, is_verified, profile_pic, phone, bio, created_at, updated_at FROM users WHERE id = $1',
      [req.user._id]
    );
    if (!rows[0]) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(formatUser(rows[0]));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update user profile
export const updateUserProfile = async (req, res) => {
  try {
    const { rows: existingRows } = await query('SELECT * FROM users WHERE id = $1', [req.user._id]);
    const existing = existingRows[0];

    if (!existing) {
      return res.status(404).json({ message: 'User not found' });
    }

    const name = req.body.name || existing.name;
    const phone = req.body.phone !== undefined ? req.body.phone : existing.phone;
    const bio = req.body.bio !== undefined ? req.body.bio : existing.bio;
    const profilePic = req.file ? req.file.path : existing.profile_pic;

    let password = existing.password;
    if (req.body.password) {
      const salt = await bcrypt.genSalt(10);
      password = await bcrypt.hash(req.body.password, salt);
    }

    const { rows } = await query(
      `UPDATE users
       SET name = $1, phone = $2, bio = $3, profile_pic = $4, password = $5, updated_at = NOW()
       WHERE id = $6
       RETURNING id, name, email, role, profile_pic, phone, bio`,
      [name, phone, bio, profilePic, password, req.user._id]
    );

    const updated = rows[0];
    res.json({
      _id: updated.id,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      profilePic: updated.profile_pic || '',
      phone: updated.phone || '',
      bio: updated.bio || ''
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
