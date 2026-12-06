import mongoose from 'mongoose';

const medicineSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  type: { 
    type: String, 
    enum: ['unused', 'sell', 'expired'], 
    required: true 
  },
  quantity: { type: String, required: true },
  expiryDate: { type: String, required: true },
  city: { type: String, default: '', trim: true },
  pincode: { type: String, default: '', trim: true },
  details: { type: String },
  image: { type: String }, // Cloudinary URL
  postedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User',
    required: true
  },
  status: { type: String, default: 'available' }, // available, reserved, closed
  orderStatus: {
    type: String,
    enum: ['none', 'reserved', 'packed', 'shipped', 'delivered'],
    default: 'none'
  },
  trackingNote: { type: String, default: '' },
  safetyAccepted: { type: Boolean, default: false },
  purchasedBy: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User'
  },
  purchasedAt: { type: Date },
  shippingAddress: {
    street: String,
    city: String,
    postalCode: String,
    phone: String
  }
}, { timestamps: true });

export default mongoose.model('Medicine', medicineSchema);
