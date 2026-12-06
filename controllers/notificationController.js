import { query } from '../config/db.js';
import { formatNotification, isUuid } from '../utils/formatters.js';

// Get current user's notifications
export const getNotifications = async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
      [req.user._id]
    );
    res.json(rows.map(formatNotification));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Mark all notifications as read (or a specific one via ?id=)
export const markNotificationsRead = async (req, res) => {
  try {
    const { id } = req.query;
    if (id && isUuid(id)) {
      await query(
        'UPDATE notifications SET read = TRUE, updated_at = NOW() WHERE id = $1 AND user_id = $2',
        [id, req.user._id]
      );
    } else {
      await query(
        'UPDATE notifications SET read = TRUE, updated_at = NOW() WHERE user_id = $1 AND read = FALSE',
        [req.user._id]
      );
    }
    res.json({ message: 'Notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
