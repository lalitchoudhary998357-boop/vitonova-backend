import express from 'express';
import { getMedicines, createMedicine, buyMedicine } from '../controllers/medicineController.js';
import { protect } from '../middleware/authMiddleware.js';
import { upload } from '../config/cloudinary.js';

const router = express.Router();

// GET all medicines (public)
router.get('/', getMedicines);

// POST a new medicine (protected)
// Uses multer upload middleware to handle the image file upload to Cloudinary
router.post('/', protect, upload.single('image'), createMedicine);

// POST buy a medicine
router.post('/:id/buy', protect, buyMedicine);

export default router;
