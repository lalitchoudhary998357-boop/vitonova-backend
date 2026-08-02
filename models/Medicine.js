import mongoose from 'mongoose';

const medicineSchema = new mongoose.Schema({
  name: { type: String, required: true },
  type: { 
    type: String, 
    enum: ['unused', 'sell', 'expired'], 
    required: true 
  },
  quantity: { type: String, required: true },
  expiryDate: { type: String, required: true },
  details: { type: String },
  image: { type: String }, // Cloudinary URL
  postedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User',
    required: true
  },
  status: { type: String, default: 'available' } // available, reserved, closed
}, { timestamps: true });

export default mongoose.model('Medicine', medicineSchema);
