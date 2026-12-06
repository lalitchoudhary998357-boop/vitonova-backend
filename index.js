import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server } from 'socket.io';

import { initDatabase, query } from './config/db.js';
import { formatNotification, isUuid } from './utils/formatters.js';
import authRoutes from './routes/authRoutes.js';
import medicineRoutes from './routes/medicineRoutes.js';
import profileRoutes from './routes/profileRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import requestRoutes from './routes/requestRoutes.js';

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

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/medicines', medicineRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/requests', requestRoutes);

// Health check (also verifies PostgreSQL connectivity)
app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', database: 'postgresql', message: 'Vitonova Backend is running' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'disconnected', message: err.message });
  }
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
    const { senderId, receiverId, text } = data || {};
    if (!isUuid(senderId) || !isUuid(receiverId) || !text?.trim()) return;

    const cleanText = text.trim();

    try {
      // Find or create conversation for this participant pair
      let { rows: convRows } = await query(
        `SELECT id FROM conversations
         WHERE LEAST(user1_id, user2_id) = LEAST($1::uuid, $2::uuid)
           AND GREATEST(user1_id, user2_id) = GREATEST($1::uuid, $2::uuid)`,
        [senderId, receiverId]
      );

      let conversationId;
      if (convRows[0]) {
        conversationId = convRows[0].id;
      } else {
        const { rows: insertedConv } = await query(
          `INSERT INTO conversations (user1_id, user2_id, last_message_text, last_message_sender, last_message_read)
           VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid), $3, $1, FALSE)
           RETURNING id`,
          [senderId, receiverId, cleanText]
        );
        conversationId = insertedConv[0].id;
      }

      const { rows: msgRows } = await query(
        `INSERT INTO messages (conversation_id, sender_id, text)
         VALUES ($1, $2, $3)
         RETURNING id, conversation_id, sender_id, text, read, created_at`,
        [conversationId, senderId, cleanText]
      );

      await query(
        `UPDATE conversations
         SET last_message_text = $1, last_message_sender = $2, last_message_read = FALSE, updated_at = NOW()
         WHERE id = $3`,
        [cleanText, senderId, conversationId]
      );

      const savedMsg = {
        _id: msgRows[0].id,
        conversationId: msgRows[0].conversation_id,
        sender: msgRows[0].sender_id,
        text: msgRows[0].text,
        read: msgRows[0].read,
        createdAt: msgRows[0].created_at
      };

      // Emit to receiver room
      io.to(String(receiverId)).emit('receiveMessage', savedMsg);

      // Persist & emit notification to receiver
      const { rows: senderRows } = await query('SELECT name FROM users WHERE id = $1', [senderId]);
      const { rows: notifRows } = await query(
        `INSERT INTO notifications (user_id, title, message)
         VALUES ($1, 'New Message', $2)
         RETURNING *`,
        [receiverId, `${senderRows[0]?.name || 'Someone'}: ${cleanText.slice(0, 60)}`]
      );
      if (notifRows[0]) {
        io.to(String(receiverId)).emit('newNotification', formatNotification(notifRows[0]));
      }

      // Confirm back to sender
      socket.emit('messageSent', savedMsg);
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

// Initialize PostgreSQL schema then start server
initDatabase()
  .catch((err) => console.error('PostgreSQL initialization error:', err.message))
  .finally(() => {
    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  });
