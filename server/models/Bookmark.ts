
import mongoose, { Schema } from 'mongoose';

const BookmarkSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    docId: {
      type: String,
      required: true,
      index: true,
    },
    docTitle: {
      type: String,
      default: '',
    },
    pageNumber: {
      type: Number,
      required: true,
    },
    note: {
      type: String,
      default: '',
    },
    snippet: {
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

export const BookmarkModel =
  mongoose.models.Bookmark ||
  mongoose.model('Bookmark', BookmarkSchema, 'bookmarks');
