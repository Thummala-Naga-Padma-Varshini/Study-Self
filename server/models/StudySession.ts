import mongoose, { Schema } from 'mongoose';

const StudySessionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    durationMinutes: { type: Number, required: true },
    mode: {
      type: String,
      enum: ['focus', 'break', 'flashcards', 'quiz', 'reading'],
      required: true,
    },
    docId: { type: String, default: null },
    topic: { type: String, default: '' },
    completedAt: { type: String, required: true },
  },
  { versionKey: false }
);

export const StudySessionModel =
  mongoose.models.StudySession ||
  mongoose.model('StudySession', StudySessionSchema, 'studySessions');