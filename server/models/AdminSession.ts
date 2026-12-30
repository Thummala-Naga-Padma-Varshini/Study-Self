import mongoose, { Schema } from 'mongoose';

const AdminSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    email: { type: String, required: true },
    createdAt: { type: String, required: true },
    expiresAt: { type: Number, required: true, index: true },
  },
  {
    versionKey: false,
    timestamps: false,
  }
);

export const AdminSessionModel =
  mongoose.models.AdminSession ||
  mongoose.model('AdminSession', AdminSessionSchema, 'adminSessions');