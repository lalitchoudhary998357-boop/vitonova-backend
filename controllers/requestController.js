import { query } from '../config/db.js';
import { formatNotification, isUuid } from '../utils/formatters.js';

const formatRequest = (row) => ({
  _id: row.id,
  medicineName: row.medicine_name,
  quantity: row.quantity,
  city: row.city,
  urgency: row.urgency,
  notes: row.notes || '',
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  requestedBy: row.req_user_id
    ? {
        _id: row.req_user_id,
        name: row.req_user_name,
        role: row.req_user_role,
        profilePic: row.req_user_pic || ''
      }
    : row.requested_by,
  fulfilledBy: row.ful_user_id
    ? {
        _id: row.ful_user_id,
        name: row.ful_user_name,
        role: row.ful_user_role
      }
    : null
});

const REQUEST_SELECT = `
  SELECT r.*,
         ru.id AS req_user_id, ru.name AS req_user_name, ru.role AS req_user_role, ru.profile_pic AS req_user_pic,
         fu.id AS ful_user_id, fu.name AS ful_user_name, fu.role AS ful_user_role
  FROM requests r
  JOIN users ru ON r.requested_by = ru.id
  LEFT JOIN users fu ON r.fulfilled_by = fu.id
`;

// Get all medicine requests
export const getRequests = async (req, res) => {
  try {
    const { rows } = await query(
      `${REQUEST_SELECT} ORDER BY (CASE WHEN r.status = 'open' THEN 0 ELSE 1 END), r.created_at DESC`
    );
    res.json(rows.map(formatRequest));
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

    const { rows: inserted } = await query(
      `INSERT INTO requests (medicine_name, quantity, city, urgency, notes, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [medicineName.trim(), quantity.trim(), city.trim(), urgency === 'urgent' ? 'urgent' : 'normal', notes || '', req.user._id]
    );

    const { rows } = await query(`${REQUEST_SELECT} WHERE r.id = $1`, [inserted[0].id]);
    res.status(201).json(formatRequest(rows[0]));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Mark request as fulfilled
export const fulfillRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(404).json({ message: 'Request not found' });
    }

    const { rows: existingRows } = await query('SELECT * FROM requests WHERE id = $1', [id]);
    const request = existingRows[0];

    if (!request) {
      return res.status(404).json({ message: 'Request not found' });
    }

    if (request.status === 'fulfilled') {
      return res.status(400).json({ message: 'This request has already been fulfilled' });
    }

    if (String(request.requested_by) === String(req.user._id)) {
      return res.status(400).json({ message: 'You can delete your own request instead of fulfilling it' });
    }

    await query(
      `UPDATE requests SET status = 'fulfilled', fulfilled_by = $1, updated_at = NOW() WHERE id = $2`,
      [req.user._id, id]
    );

    const { rows: notifRows } = await query(
      `INSERT INTO notifications (user_id, title, message, link)
       VALUES ($1, $2, $3, '/requests')
       RETURNING *`,
      [
        request.requested_by,
        'Medicine Request Fulfilled!',
        `${req.user.name} offered to fulfill your request for ${request.medicine_name}. Check chat to coordinate delivery!`
      ]
    );

    const io = req.app.get('io');
    if (io && notifRows[0]) {
      io.to(String(request.requested_by)).emit('newNotification', formatNotification(notifRows[0]));
    }

    const { rows } = await query(`${REQUEST_SELECT} WHERE r.id = $1`, [id]);
    res.json(formatRequest(rows[0]));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Delete own request
export const deleteRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isUuid(id)) {
      return res.status(404).json({ message: 'Request not found' });
    }

    const { rows } = await query('SELECT * FROM requests WHERE id = $1', [id]);
    const request = rows[0];

    if (!request) {
      return res.status(404).json({ message: 'Request not found' });
    }

    if (String(request.requested_by) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to delete this request' });
    }

    await query('DELETE FROM requests WHERE id = $1', [id]);
    res.json({ message: 'Request deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
