import mongoose, { Schema } from 'mongoose';

const FlashcardSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    front: { type: String, required: true },
    back: { type: String, required: true },
    sourceDocId: { type: String, required: true, index: true },
    sourceDocTitle: { type: String, default: '' },
    pageNumber: { type: Number, required: true },
    subject: { type: String, default: '' },
    topic: { type: String, default: '' },
    chapter: { type: String, default: '' },
    sourceAnswer: { type: String, default: null },
    isAiGenerated: { type: Boolean, default: false },
    easeFactor: { type: Number, default: 2.5 },
    intervalDays: { type: Number, default: 0 },
    repetitions: { type: Number, default: 0 },
    dueAt: { type: String, required: true },
    lastReviewedAt: { type: String, default: null },
    createdAt: { type: String, required: true },
    lastRating: {
      type: String,
      enum: ['again', 'hard', 'good', 'easy', null],
      default: null,
    },
    reviewCount: { type: Number, default: 0 },
    lapseCount: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const FlashcardModel =
  mongoose.models.Flashcard ||
  mongoose.model('Flashcard', FlashcardSchema, 'flashcards');