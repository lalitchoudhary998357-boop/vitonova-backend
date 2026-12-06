import Notification from '../models/Notification.js';

// Get current user's notifications
export const getNotifications = async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30);
    res.json(notifications);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Mark all notifications as read (or a specific one via ?id=)
export const markNotificationsRead = async (req, res) => {
  try {
    const { id } = req.query;
    if (id) {
      await Notification.findOneAndUpdate(
        { _id: id, user: req.user._id },
        { $set: { read: true } }
      );
    } else {
      await Notification.updateMany(
        { user: req.user._id, read: false },
        { $set: { read: true } }
      );
    }
    res.json({ message: 'Notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
