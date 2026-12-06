import mongoose from 'mongoose';

const requestSchema = new mongoose.Schema({
  medicineName: { type: String, required: true, trim: true },
  quantity: { type: String, required: true, trim: true },
  city: { type: String, required: true, trim: true },
  urgency: { type: String, enum: ['normal', 'urgent'], default: 'normal' },
  notes: { type: String, default: '' },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['open', 'fulfilled'],
    default: 'open'
  },
  fulfilledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  }
}, { timestamps: true });

export default mongoose.model('Request', requestSchema);
