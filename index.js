import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server } from 'socket.io';

import authRoutes from './routes/authRoutes.js';
import medicineRoutes from './routes/medicineRoutes.js';
import profileRoutes from './routes/profileRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import requestRoutes from './routes/requestRoutes.js';
import Conversation from './models/Conversation.js';
import Message from './models/Message.js';
import Notification from './models/Notification.js';
import User from './models/User.js';

dotenv.config();

const app = express();
const httpServer = createServer(app);

// Setup Socket.io
const io = new Server(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

app.set('io', io);

const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Database Connection
mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
  .then(() => console.log('MongoDB connected successfully'))
  .catch((err) => console.error('MongoDB connection error:', err));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/medicines', medicineRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/requests', requestRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Vitonova Backend is running' });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Error:', err);
  res.status(500).json({ message: err.message || 'Internal Server Error' });
});

const userSockets = new Map();

io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  socket.on('setup', (userId) => {
    if (!userId) return;
    const idStr = String(userId);
    socket.userId = idStr;
    userSockets.set(idStr, socket.id);
    socket.join(idStr);
    console.log(`User ${idStr} joined their personal room`);
  });

  socket.on('sendMessage', async (data) => {
    const { senderId, receiverId, text } = data;
    if (!senderId || !receiverId || !text?.trim()) return;

    try {
      let conversation = await Conversation.findOne({
        participants: { $all: [senderId, receiverId] }
      });

      if (!conversation) {
        conversation = await Conversation.create({
          participants: [senderId, receiverId]
        });
      }

      const newMessage = await Message.create({
        conversationId: conversation._id,
        sender: senderId,
        text: text.trim()
      });

      conversation.lastMessage = {
        text: text.trim(),
        sender: senderId,
        read: false
      };
      await conversation.save();

      // Emit to receiver room
      io.to(String(receiverId)).emit('receiveMessage', {
        ...newMessage._doc,
        conversationId: conversation._id
      });

      // Persist & emit notification to receiver
      const senderUser = await User.findById(senderId).select('name');
      const notif = await Notification.create({
        user: receiverId,
        title: 'New Message',
        message: `${senderUser?.name || 'Someone'}: ${text.trim().slice(0, 60)}`
      });
      io.to(String(receiverId)).emit('newNotification', notif);

      // Confirm back to sender
      socket.emit('messageSent', newMessage);
    } catch (err) {
      console.error('Socket message error:', err);
    }
  });

  socket.on('disconnect', () => {
    console.log(`User disconnected: ${socket.id}`);
    for (const [userId, socketId] of userSockets.entries()) {
      if (socketId === socket.id) {
        userSockets.delete(userId);
        break;
      }
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
