import Request from '../models/Request.js';
import Notification from '../models/Notification.js';

// Get all medicine requests
export const getRequests = async (req, res) => {
  try {
    const requests = await Request.find()
      .populate('requestedBy', 'name role profilePic')
      .populate('fulfilledBy', 'name role')
      .sort({ status: 1, createdAt: -1 });
    res.json(requests);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Create a new medicine request
export const createRequest = async (req, res) => {
  try {
    const { medicineName, quantity, city, urgency, notes } = req.body;

    if (!medicineName || !quantity || !city) {
      return res.status(400).json({ message: 'Medicine name, quantity, and city are required.' });
    }

    const request = await Request.create({
      medicineName,
      quantity,
      city,
      urgency: urgency || 'normal',
      notes: notes || '',
      requestedBy: req.user._id
    });

    const populated = await Request.findById(request._id).populate('requestedBy', 'name role profilePic');
    res.status(201).json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Mark request as fulfilled
export const fulfillRequest = async (req, res) => {
  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: 'Request not found' });
    }

    if (request.status === 'fulfilled') {
      return res.status(400).json({ message: 'This request has already been fulfilled' });
    }

    if (String(request.requestedBy) === String(req.user._id)) {
      return res.status(400).json({ message: 'You can delete your own request instead of fulfilling it' });
    }

    request.status = 'fulfilled';
    request.fulfilledBy = req.user._id;
    await request.save();

    const notif = await Notification.create({
      user: request.requestedBy,
      title: 'Medicine Request Fulfilled!',
      message: `${req.user.name} offered to fulfill your request for ${request.medicineName}. Check chat to coordinate delivery!`,
      link: '/requests'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(String(request.requestedBy)).emit('newNotification', notif);
    }

    const populated = await Request.findById(request._id)
      .populate('requestedBy', 'name role profilePic')
      .populate('fulfilledBy', 'name role');
    res.json(populated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delete own request
export const deleteRequest = async (req, res) => {
  try {
    const request = await Request.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ message: 'Request not found' });
    }

    if (String(request.requestedBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this request' });
    }

    await request.deleteOne();
    res.json({ message: 'Request deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
