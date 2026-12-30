import mongoose, { Schema } from 'mongoose';

const AdminAuthSchema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    claimedAt: { type: String, required: true },
  },
  {
    versionKey: false,
    timestamps: false,
  }
);

export const AdminAuthModel =
  mongoose.models.AdminAuth ||
  mongoose.model('AdminAuth', AdminAuthSchema, 'adminAuth');