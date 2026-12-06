import Medicine from '../models/Medicine.js';
import Notification from '../models/Notification.js';

const isExpiredDate = (expiryDate) => {
  if (!expiryDate) return false;
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  // Handle YYYY-MM format from <input type="month">
  if (/^\d{4}-\d{2}$/.test(expiryDate)) {
    return expiryDate < currentYM;
  }
  const parsed = new Date(expiryDate);
  return !Number.isNaN(parsed.getTime()) && parsed < now;
};

// Get all medicines (supports ?filter, ?search, ?city, ?availableOnly)
export const getMedicines = async (req, res) => {
  try {
    const { filter, search, city, availableOnly } = req.query;
    const query = {};

    if (filter && filter !== 'All') {
      if (filter === 'Unused (Free)') query.type = 'unused';
      else if (filter === 'For Sale') query.type = 'sell';
      else if (filter === 'Buying Expired') query.type = 'expired';
    }

    if (availableOnly === 'true') {
      query.status = 'available';
    }

    if (city && city.trim()) {
      const cityRegex = new RegExp(city.trim(), 'i');
      query.$or = [{ city: cityRegex }, { pincode: cityRegex }];
    }

    if (search && search.trim()) {
      const searchRegex = new RegExp(search.trim(), 'i');
      const searchConditions = [
        { name: searchRegex },
        { details: searchRegex },
        { city: searchRegex }
      ];
      if (query.$or) {
        query.$and = [{ $or: query.$or }, { $or: searchConditions }];
        delete query.$or;
      } else {
        query.$or = searchConditions;
      }
    }

    const medicines = await Medicine.find(query)
      .populate('postedBy', 'name role profilePic')
      .sort({ createdAt: -1 });

    res.json(medicines);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get medicines posted by the logged-in user (with buyer shipping details)
export const getMyListings = async (req, res) => {
  try {
    const listings = await Medicine.find({ postedBy: req.user._id })
      .populate('purchasedBy', 'name email phone')
      .sort({ createdAt: -1 });
    res.json(listings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get medicines claimed/bought by the logged-in user
export const getMyOrders = async (req, res) => {
  try {
    const orders = await Medicine.find({ purchasedBy: req.user._id })
      .populate('postedBy', 'name email phone role')
      .sort({ purchasedAt: -1, createdAt: -1 });
    res.json(orders);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Create a medicine post
export const createMedicine = async (req, res) => {
  try {
    const { name, type, quantity, expiryDate, details, city, pincode } = req.body;

    if ((type === 'sell' || type === 'expired') && req.user.role !== 'store') {
      return res.status(403).json({
        message: 'Only verified Medical Store accounts can sell medicines or buy expired stock.'
      });
    }

    let image = null;
    if (req.file) {
      image = req.file.path;
    }

    const medicine = await Medicine.create({
      name,
      type,
      quantity,
      expiryDate,
      city: city || '',
      pincode: pincode || '',
      details,
      image,
      postedBy: req.user._id
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('newNotification', {
        title: 'New Medicine Posted!',
        message: `${name} (${quantity}) has just been listed${city ? ` in ${city}` : ''}.`
      });
    }

    res.status(201).json(medicine);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Buy/Claim a medicine
export const buyMedicine = async (req, res) => {
  try {
    const { id } = req.params;
    const { street, city, postalCode, phone, safetyAccepted } = req.body;

    if (!street || !city || !postalCode || !phone) {
      return res.status(400).json({ message: 'Please fill in all delivery address fields.' });
    }

    if (!safetyAccepted) {
      return res.status(400).json({ message: 'Please confirm the medicine safety check before ordering.' });
    }

    const medicine = await Medicine.findById(id);
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.postedBy) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot buy or claim your own medicine listing.' });
    }

    if (medicine.type === 'expired' || isExpiredDate(medicine.expiryDate)) {
      return res.status(400).json({ message: 'Expired medicines cannot be claimed for use.' });
    }

    if (medicine.status !== 'available') {
      return res.status(400).json({ message: 'Medicine is no longer available' });
    }

    medicine.status = 'reserved';
    medicine.orderStatus = 'reserved';
    medicine.purchasedBy = req.user._id;
    medicine.purchasedAt = new Date();
    medicine.safetyAccepted = true;
    medicine.shippingAddress = { street, city, postalCode, phone };

    await medicine.save();

    // Persist & emit notification to the seller/donor
    const notif = await Notification.create({
      user: medicine.postedBy,
      title: 'New Parcel Order!',
      message: `${req.user.name} claimed ${medicine.name}. Parcel to ${city} (${postalCode}).`,
      link: '/orders'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(String(medicine.postedBy)).emit('newNotification', notif);
    }

    res.json({ message: 'Order placed successfully! It will be parceled to your address.', medicine });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update parcel/order status (Seller/Donor only)
export const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { orderStatus, trackingNote } = req.body;
    const validStatuses = ['reserved', 'packed', 'shipped', 'delivered'];

    if (!validStatuses.includes(orderStatus)) {
      return res.status(400).json({ message: 'Invalid order status' });
    }

    const medicine = await Medicine.findById(id);
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.postedBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to update this order' });
    }

    if (!medicine.purchasedBy) {
      return res.status(400).json({ message: 'This medicine has not been claimed yet' });
    }

    medicine.orderStatus = orderStatus;
    if (typeof trackingNote === 'string') {
      medicine.trackingNote = trackingNote;
    }
    if (orderStatus === 'delivered') {
      medicine.status = 'closed';
    }

    await medicine.save();

    const notif = await Notification.create({
      user: medicine.purchasedBy,
      title: `Order ${orderStatus.toUpperCase()}`,
      message: `Your order for ${medicine.name} is now ${orderStatus}.${trackingNote ? ` Note: ${trackingNote}` : ''}`,
      link: '/orders'
    });

    const io = req.app.get('io');
    if (io) {
      io.to(String(medicine.purchasedBy)).emit('newNotification', notif);
    }

    res.json({ message: 'Order status updated', medicine });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delete an available listing (Owner only)
export const deleteMedicine = async (req, res) => {
  try {
    const medicine = await Medicine.findById(req.params.id);
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.postedBy) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this listing' });
    }

    if (medicine.status !== 'available') {
      return res.status(400).json({ message: 'Cannot delete a medicine that has already been claimed/ordered' });
    }

    await medicine.deleteOne();
    res.json({ message: 'Listing removed successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
