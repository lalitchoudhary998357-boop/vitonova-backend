import express from 'express';
import { getUserProfile, updateUserProfile } from '../controllers/profileController.js';
import { protect } from '../middleware/authMiddleware.js';
import { upload } from '../config/cloudinary.js';

const router = express.Router();

router.get('/', protect, getUserProfile);
router.put('/', protect, upload.single('profilePic'), updateUserProfile);

export default router;
