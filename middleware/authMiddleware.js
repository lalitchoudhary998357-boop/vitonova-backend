import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';
import { formatUser, isUuid } from '../utils/formatters.js';

export const protect = async (req, res, next) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      const token = req.headers.authorization.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      if (!isUuid(decoded.id)) {
        return res.status(401).json({ message: 'Not authorized, please log in again' });
      }

      const { rows } = await query(
        'SELECT id, name, email, role, license_number, is_verified, profile_pic, phone, bio, created_at, updated_at FROM users WHERE id = $1',
        [decoded.id]
      );

      if (!rows[0]) {
        return res.status(401).json({ message: 'Not authorized, user not found' });
      }

      req.user = formatUser(rows[0]);
      return next();
    } catch (error) {
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  return res.status(401).json({ message: 'Not authorized, no token' });
};
