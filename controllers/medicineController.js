import { query } from '../config/db.js';
import { formatNotification, isUuid } from '../utils/formatters.js';

const isExpiredDate = (expiryDate) => {
  if (!expiryDate) return false;
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (/^\d{4}-\d{2}$/.test(expiryDate)) {
    return expiryDate < currentYM;
  }
  const parsed = new Date(expiryDate);
  return !Number.isNaN(parsed.getTime()) && parsed < now;
};

const formatMedicine = (row) => ({
  _id: row.id,
  name: row.name,
  type: row.type,
  quantity: row.quantity,
  expiryDate: row.expiry_date,
  city: row.city || '',
  pincode: row.pincode || '',
  details: row.details || '',
  image: row.image || null,
  status: row.status,
  orderStatus: row.order_status,
  trackingNote: row.tracking_note || '',
  safetyAccepted: row.safety_accepted,
  purchasedAt: row.purchased_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  postedBy: row.poster_id
    ? {
        _id: row.poster_id,
        name: row.poster_name,
        role: row.poster_role,
        profilePic: row.poster_pic || '',
        email: row.poster_email,
        phone: row.poster_phone
      }
    : row.posted_by,
  purchasedBy: row.buyer_id
    ? {
        _id: row.buyer_id,
        name: row.buyer_name,
        email: row.buyer_email,
        phone: row.buyer_phone
      }
    : row.purchased_by || null,
  shippingAddress:
    row.shipping_street || row.shipping_city || row.shipping_postal_code || row.shipping_phone
      ? {
          street: row.shipping_street || '',
          city: row.shipping_city || '',
          postalCode: row.shipping_postal_code || '',
          phone: row.shipping_phone || ''
        }
      : undefined
});

// Get all medicines (supports ?filter, ?search, ?city, ?availableOnly)
export const getMedicines = async (req, res) => {
  try {
    const { filter, search, city, availableOnly } = req.query;
    const conditions = [];
    const params = [];

    if (filter && filter !== 'All') {
      let typeVal = null;
      if (filter === 'Unused (Free)') typeVal = 'unused';
      else if (filter === 'For Sale') typeVal = 'sell';
      else if (filter === 'Buying Expired') typeVal = 'expired';

      if (typeVal) {
        params.push(typeVal);
        conditions.push(`m.type = $${params.length}`);
      }
    }

    if (availableOnly === 'true') {
      conditions.push(`m.status = 'available'`);
    }

    if (city && city.trim()) {
      params.push(`%${city.trim()}%`);
      const idx = params.length;
      conditions.push(`(m.city ILIKE $${idx} OR m.pincode ILIKE $${idx})`);
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const idx = params.length;
      conditions.push(`(m.name ILIKE $${idx} OR COALESCE(m.details, '') ILIKE $${idx} OR m.city ILIKE $${idx})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await query(
      `SELECT m.*,
              u.id AS poster_id, u.name AS poster_name, u.role AS poster_role, u.profile_pic AS poster_pic
       FROM medicines m
       JOIN users u ON m.posted_by = u.id
       ${whereClause}
       ORDER BY m.created_at DESC`,
      params
    );

    res.json(rows.map(formatMedicine));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get medicines posted by the logged-in user (with buyer shipping details)
export const getMyListings = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT m.*,
              b.id AS buyer_id, b.name AS buyer_name, b.email AS buyer_email, b.phone AS buyer_phone
       FROM medicines m
       LEFT JOIN users b ON m.purchased_by = b.id
       WHERE m.posted_by = $1
       ORDER BY m.created_at DESC`,
      [req.user._id]
    );
    res.json(rows.map(formatMedicine));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get medicines claimed/bought by the logged-in user
export const getMyOrders = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT m.*,
              u.id AS poster_id, u.name AS poster_name, u.email AS poster_email, u.phone AS poster_phone, u.role AS poster_role
       FROM medicines m
       JOIN users u ON m.posted_by = u.id
       WHERE m.purchased_by = $1
       ORDER BY m.purchased_at DESC NULLS LAST, m.created_at DESC`,
      [req.user._id]
    );
    res.json(rows.map(formatMedicine));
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

    const image = req.file ? req.file.path : null;

    const { rows } = await query(
      `INSERT INTO medicines (name, type, quantity, expiry_date, city, pincode, details, image, posted_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [name?.trim(), type, quantity, expiryDate, (city || '').trim(), (pincode || '').trim(), details || '', image, req.user._id]
    );

    const io = req.app.get('io');
    if (io) {
      io.emit('newNotification', {
        title: 'New Medicine Posted!',
        message: `${name} (${quantity}) has just been listed${city ? ` in ${city}` : ''}.`
      });
    }

    res.status(201).json(formatMedicine(rows[0]));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Buy/Claim a medicine
export const buyMedicine = async (req, res) => {
  try {
    const { id } = req.params;
    const { street, city, postalCode, phone, safetyAccepted } = req.body;

    if (!isUuid(id)) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (!street || !city || !postalCode || !phone) {
      return res.status(400).json({ message: 'Please fill in all delivery address fields.' });
    }

    if (!safetyAccepted) {
      return res.status(400).json({ message: 'Please confirm the medicine safety check before ordering.' });
    }

    const { rows: medRows } = await query('SELECT * FROM medicines WHERE id = $1', [id]);
    const medicine = medRows[0];

    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.posted_by) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot buy or claim your own medicine listing.' });
    }

    if (medicine.type === 'expired' || isExpiredDate(medicine.expiry_date)) {
      return res.status(400).json({ message: 'Expired medicines cannot be claimed for use.' });
    }

    const { rows: updatedRows } = await query(
      `UPDATE medicines
       SET status = 'reserved',
           order_status = 'reserved',
           purchased_by = $1,
           purchased_at = NOW(),
           safety_accepted = TRUE,
           shipping_street = $2,
           shipping_city = $3,
           shipping_postal_code = $4,
           shipping_phone = $5,
           updated_at = NOW()
       WHERE id = $6 AND status = 'available'
       RETURNING *`,
      [req.user._id, street, city, postalCode, phone, id]
    );

    if (!updatedRows[0]) {
      return res.status(400).json({ message: 'Medicine is no longer available' });
    }

    const { rows: notifRows } = await query(
      `INSERT INTO notifications (user_id, title, message, link)
       VALUES ($1, $2, $3, '/orders')
       RETURNING *`,
      [
        medicine.posted_by,
        'New Parcel Order!',
        `${req.user.name} claimed ${medicine.name}. Parcel to ${city} (${postalCode}).`
      ]
    );

    const io = req.app.get('io');
    if (io && notifRows[0]) {
      io.to(String(medicine.posted_by)).emit('newNotification', formatNotification(notifRows[0]));
    }

    res.json({
      message: 'Order placed successfully! It will be parceled to your address.',
      medicine: formatMedicine(updatedRows[0])
    });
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

    if (!isUuid(id)) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (!validStatuses.includes(orderStatus)) {
      return res.status(400).json({ message: 'Invalid order status' });
    }

    const { rows: medRows } = await query('SELECT * FROM medicines WHERE id = $1', [id]);
    const medicine = medRows[0];

    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.posted_by) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to update this order' });
    }

    if (!medicine.purchased_by) {
      return res.status(400).json({ message: 'This medicine has not been claimed yet' });
    }

    const nextStatus = orderStatus === 'delivered' ? 'closed' : medicine.status;
    const nextNote = typeof trackingNote === 'string' ? trackingNote : medicine.tracking_note;

    const { rows: updatedRows } = await query(
      `UPDATE medicines
       SET order_status = $1, tracking_note = $2, status = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [orderStatus, nextNote, nextStatus, id]
    );

    const { rows: notifRows } = await query(
      `INSERT INTO notifications (user_id, title, message, link)
       VALUES ($1, $2, $3, '/orders')
       RETURNING *`,
      [
        medicine.purchased_by,
        `Order ${orderStatus.toUpperCase()}`,
        `Your order for ${medicine.name} is now ${orderStatus}.${nextNote ? ` Note: ${nextNote}` : ''}`
      ]
    );

    const io = req.app.get('io');
    if (io && notifRows[0]) {
      io.to(String(medicine.purchased_by)).emit('newNotification', formatNotification(notifRows[0]));
    }

    res.json({ message: 'Order status updated', medicine: formatMedicine(updatedRows[0]) });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delete an available listing (Owner only)
export const deleteMedicine = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    const { rows } = await query('SELECT * FROM medicines WHERE id = $1', [id]);
    const medicine = rows[0];

    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found' });
    }

    if (String(medicine.posted_by) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this listing' });
    }

    if (medicine.status !== 'available') {
      return res.status(400).json({ message: 'Cannot delete a medicine that has already been claimed/ordered' });
    }

    await query('DELETE FROM medicines WHERE id = $1', [id]);
    res.json({ message: 'Listing removed successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
