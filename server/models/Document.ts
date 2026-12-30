
import mongoose, { Schema } from 'mongoose';

const ChapterSchema = new Schema(
  {
    title: { type: String, required: true },
    startPage: { type: Number, required: true },
    endPage: { type: Number, required: true },
    summary: { type: String, default: '' },
  },
  { _id: false }
);

const DocumentSchema = new Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    filename: { type: String, required: true },
    displayTitle: { type: String, required: true },
    sizeBytes: { type: Number, default: 0 },
    sha256Hash: { type: String, default: '' },
    uploadedAt: { type: String, required: true },
    lastViewedAt: { type: String, default: null },
    folderId: { type: String, default: null },
    status: {
      type: String,
      enum: ['uploaded', 'processing', 'indexed', 'failed'],
      default: 'uploaded',
    },
    statusError: { type: String },
    pageCount: { type: Number, default: 0 },
    subject: { type: String, default: '' },
    topics: { type: [String], default: [] },
    keywords: { type: [String], default: [] },
    chapters: { type: [ChapterSchema], default: [] },
    summary: { type: String, default: '' },
    totalWords: { type: Number, default: 0 },
    viewCount: { type: Number, default: 0 },
    extractionMethod: {
      type: String,
      enum: ['text-layer', 'gemini-ocr', 'none'],
    },
    lastReadPage: { type: Number },
    readPages: { type: [Number], default: [] },
    chapterProgress: {
      type: Map,
      of: Number,
      default: {},
    },
  },
  {
    versionKey: false,
  }
);

export const DocumentModel =
  mongoose.models.Document ||
  mongoose.model('Document', DocumentSchema, 'documents');
