import dotenv from 'dotenv';
import { query, pool } from './config/db.js';

dotenv.config();

const deleteUser = async () => {
  const email = process.argv[2] || 'lalitchoudhary998357@gmail.com';
  await query('DELETE FROM users WHERE email = $1', [email]);
  console.log(`Deleted user (if existed): ${email}`);
  await pool.end();
  process.exit(0);
};

deleteUser().catch((err) => {
  console.error(err);
  process.exit(1);
});
