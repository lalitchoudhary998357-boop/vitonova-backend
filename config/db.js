import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;
const isLocalDb =
  !connectionString ||
  connectionString.includes('localhost') ||
  connectionString.includes('127.0.0.1');

export const pool = new Pool({
  connectionString,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 8000
});

export const query = (text, params) => pool.query(text, params);

export const initDatabase = async () => {
  if (!connectionString) {
    console.warn('DATABASE_URL is not set! Please configure PostgreSQL DATABASE_URL.');
    return false;
  }

  const schemaSql = `
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'individual' CHECK (role IN ('individual', 'store')),
      license_number TEXT,
      is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      otp TEXT,
      otp_expires TIMESTAMPTZ,
      otp_last_sent_at TIMESTAMPTZ,
      profile_pic TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('unused', 'sell', 'expired')),
      quantity TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      pincode TEXT NOT NULL DEFAULT '',
      details TEXT,
      image TEXT,
      posted_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'available',
      order_status TEXT NOT NULL DEFAULT 'none' CHECK (order_status IN ('none', 'reserved', 'packed', 'shipped', 'delivered')),
      tracking_note TEXT NOT NULL DEFAULT '',
      safety_accepted BOOLEAN NOT NULL DEFAULT FALSE,
      purchased_by UUID REFERENCES users(id) ON DELETE SET NULL,
      purchased_at TIMESTAMPTZ,
      shipping_street TEXT,
      shipping_city TEXT,
      shipping_postal_code TEXT,
      shipping_phone TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user1_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user2_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_message_text TEXT,
      last_message_sender UUID REFERENCES users(id) ON DELETE SET NULL,
      last_message_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS conversations_pair_idx
      ON conversations (LEAST(user1_id, user2_id), GREATEST(user1_id, user2_id));

    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT NOT NULL DEFAULT '',
      read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS requests (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      medicine_name TEXT NOT NULL,
      quantity TEXT NOT NULL,
      city TEXT NOT NULL,
      urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('normal', 'urgent')),
      notes TEXT NOT NULL DEFAULT '',
      requested_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled')),
      fulfilled_by UUID REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `;

  await pool.query(schemaSql);
  console.log('PostgreSQL connected and tables initialized');
  return true;
};
