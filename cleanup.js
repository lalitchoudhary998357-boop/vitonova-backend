import mongoose from 'mongoose';
import dotenv from 'dotenv';
dotenv.config();

const deleteUser = async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  await db.collection('users').deleteOne({ email: 'lalitchoudhary998357@gmail.com' });
  console.log('User deleted successfully');
  process.exit(0);
};

deleteUser();
