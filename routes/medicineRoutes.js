import express from 'express';
import {
  getMedicines,
  getMyListings,
  getMyOrders,
  createMedicine,
  buyMedicine,
  updateOrderStatus,
  deleteMedicine
} from '../controllers/medicineController.js';
import { protect } from '../middleware/authMiddleware.js';
import { upload } from '../config/cloudinary.js';

const router = express.Router();

// GET all medicines (public)
router.get('/', getMedicines);

// GET seller listings & buyer orders (protected)
router.get('/my-listings', protect, getMyListings);
router.get('/my-orders', protect, getMyOrders);

// POST a new medicine (protected)
router.post('/', protect, upload.single('image'), createMedicine);

// POST buy/claim a medicine (protected)
router.post('/:id/buy', protect, buyMedicine);

// PATCH update parcel status (protected, owner only)
router.patch('/:id/order-status', protect, updateOrderStatus);

// DELETE an available medicine listing (protected, owner only)
router.delete('/:id', protect, deleteMedicine);

export default router;
