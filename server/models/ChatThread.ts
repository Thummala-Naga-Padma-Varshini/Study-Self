import mongoose, { Schema } from 'mongoose';

const ChatReferenceSchema = new Schema(
  {
    docId: { type: String, required: true },
    docTitle: { type: String, required: true },
    pageNumber: { type: Number, required: true },
    excerpt: { type: String, default: '' },
  },
  { _id: false }
);

const ChatMessageSchema = new Schema(
  {
    id: { type: String, required: true },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: { type: String, required: true },
    references: { type: [ChatReferenceSchema], default: [] },
    foundInDocs: { type: Boolean },
    mode: {
      type: String,
      enum: ['direct', 'socratic'],
    },
    depth: {
      type: String,
      enum: ['eli5', 'exam', 'deep'],
    },
    createdAt: { type: String, required: true },
  },
  { _id: false }
);

const ChatThreadSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    docIds: { type: [String], default: [] },
    messages: { type: [ChatMessageSchema], default: [] },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

export const ChatThreadModel =
  mongoose.models.ChatThread ||
  mongoose.model('ChatThread', ChatThreadSchema, 'chatThreads');