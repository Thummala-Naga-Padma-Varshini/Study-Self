
import mongoose, { Schema } from 'mongoose';

const FolderSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
    },
    color: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      default: '',
    },
    createdAt: {
      type: String,
      required: true,
    },
  },
  {
    versionKey: false,
  }
);

export const FolderModel =
  mongoose.models.Folder ||
  mongoose.model('Folder', FolderSchema, 'folders');
