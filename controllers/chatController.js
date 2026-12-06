import { query } from '../config/db.js';
import { isUuid } from '../utils/formatters.js';

// Get all conversations for a user
export const getConversations = async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT c.*,
              u1.id AS u1_id, u1.name AS u1_name, u1.profile_pic AS u1_pic, u1.role AS u1_role,
              u2.id AS u2_id, u2.name AS u2_name, u2.profile_pic AS u2_pic, u2.role AS u2_role
       FROM conversations c
       JOIN users u1 ON c.user1_id = u1.id
       JOIN users u2 ON c.user2_id = u2.id
       WHERE c.user1_id = $1 OR c.user2_id = $1
       ORDER BY c.updated_at DESC`,
      [req.user._id]
    );

    const formatted = rows.map((row) => ({
      _id: row.id,
      participants: [
        { _id: row.u1_id, name: row.u1_name, profilePic: row.u1_pic || '', role: row.u1_role },
        { _id: row.u2_id, name: row.u2_name, profilePic: row.u2_pic || '', role: row.u2_role }
      ],
      lastMessage: row.last_message_text
        ? {
            text: row.last_message_text,
            sender: row.last_message_sender,
            read: row.last_message_read
          }
        : undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));

    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get messages for a specific conversation
export const getMessages = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!isUuid(userId)) {
      return res.json([]);
    }

    const { rows: convRows } = await query(
      `SELECT id, last_message_sender
       FROM conversations
       WHERE LEAST(user1_id, user2_id) = LEAST($1::uuid, $2::uuid)
         AND GREATEST(user1_id, user2_id) = GREATEST($1::uuid, $2::uuid)`,
      [req.user._id, userId]
    );

    if (!convRows[0]) {
      return res.json([]);
    }

    const conv = convRows[0];

    const { rows: msgRows } = await query(
      `SELECT id, conversation_id, sender_id, text, read, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC`,
      [conv.id]
    );

    // Mark unread messages from the other user as read
    await query(
      `UPDATE messages SET read = TRUE, updated_at = NOW()
       WHERE conversation_id = $1 AND sender_id = $2 AND read = FALSE`,
      [conv.id, userId]
    );

    if (String(conv.last_message_sender) === String(userId)) {
      await query(
        'UPDATE conversations SET last_message_read = TRUE WHERE id = $1',
        [conv.id]
      );
    }

    const formatted = msgRows.map((m) => ({
      _id: m.id,
      conversationId: m.conversation_id,
      sender: m.sender_id,
      text: m.text,
      read: m.read,
      createdAt: m.created_at
    }));

    res.json(formatted);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
