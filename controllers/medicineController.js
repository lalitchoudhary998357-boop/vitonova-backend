import Medicine from '../models/Medicine.js';
import Notification from '../models/Notification.js';

// Get all medicines
export const getMedicines = async (req, res) => {
  try {
    const filter = req.query.filter;
    let query = {};
    
    if (filter && filter !== 'All') {
      if (filter === 'Unused (Free)') query.type = 'unused';
      else if (filter === 'For Sale') query.type = 'sell';
      else if (filter === 'Buying Expired') query.type = 'expired';
    }

    const medicines = await Medicine.find(query).populate('postedBy', 'name role').sort({ createdAt: -1 });
    res.json(medicines);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Create a medicine post
export const createMedicine = async (req, res) => {
  try {
    const { name, type, quantity, expiryDate, details } = req.body;
    
    // Process image url if uploaded via Cloudinary
    let image = null;
    if (req.file) {
      image = req.file.path;
    }

    const medicine = await Medicine.create({
      name,
      type,
      quantity,
      expiryDate,
      details,
      image,
      postedBy: req.user._id
    });

    const savedMedicine = await medicine.save();

    // Create a notification for all other users
    const io = req.app.get('io');
    if (io) {
      const notification = {
        title: 'New Medicine Posted!',
        message: `${name} has just been posted.`,
      };
      
      // Emit to all connected clients
      io.emit('newNotification', notification);
      
      // We could also save it to DB for all users, but for simplicity, we emit real-time
      // and maybe save a global notification if needed.
    }

    res.status(201).json(savedMedicine);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Buy/Claim a medicine
export const buyMedicine = async (req, res) => {
  try {
    const { id } = req.params;
    const { street, city, postalCode, phone } = req.body;

    const medicine = await Medicine.findById(id);
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (medicine.status !== 'available') {
      return res.status(400).json({ message: 'Medicine is no longer available' });
    }

    medicine.status = 'reserved';
    medicine.purchasedBy = req.user._id;
    medicine.shippingAddress = { street, city, postalCode, phone };

    await medicine.save();

    res.json({ message: 'Order placed successfully! It will be delivered to your address.', medicine });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};