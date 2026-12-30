import mongoose, { Schema } from 'mongoose';

const QuizAnswerSchema = new Schema(
  {
    questionId: { type: String, required: true },
    topic: { type: String, default: '' },
    sourceDocId: { type: String, default: '' },
    sourceDocTitle: { type: String, default: '' },
    pageNumber: { type: Number },
    userAnswer: { type: Schema.Types.Mixed, required: true },
    isCorrect: { type: Boolean, required: true },
    score: { type: Number, required: true },
    aiFeedback: { type: String, default: '' },
    missingPoints: { type: [String], default: [] },
  },
  { _id: false }
);

const QuizAttemptSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    mode: {
      type: String,
      enum: ['practice', 'exam'],
      required: true,
    },
    docIds: { type: [String], default: [] },
    topic: { type: String, default: '' },
    questionCount: { type: Number, required: true },
    score: { type: Number, required: true },
    totalPoints: { type: Number, required: true },
    timeSpentSeconds: { type: Number, default: 0 },
    answers: { type: [QuizAnswerSchema], default: [] },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

export const QuizAttemptModel =
  mongoose.models.QuizAttempt ||
  mongoose.model('QuizAttempt', QuizAttemptSchema, 'quizAttempts');