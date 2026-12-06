export const isUuid = (val) =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

export const formatUser = (row) => {
  if (!row) return null;
  return {
    _id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    licenseNumber: row.license_number,
    isVerified: row.is_verified,
    profilePic: row.profile_pic || '',
    phone: row.phone || '',
    bio: row.bio || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

export const formatNotification = (row) => ({
  _id: row.id,
  user: row.user_id,
  title: row.title,
  message: row.message,
  link: row.link || '',
  read: row.read,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});
