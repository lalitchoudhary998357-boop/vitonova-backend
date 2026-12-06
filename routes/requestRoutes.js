import express from 'express';
import { getRequests, createRequest, fulfillRequest, deleteRequest } from '../controllers/requestController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', getRequests);
router.post('/', protect, createRequest);
router.patch('/:id/fulfill', protect, fulfillRequest);
router.delete('/:id', protect, deleteRequest);

export default router;
