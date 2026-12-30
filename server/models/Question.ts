import mongoose, { Schema } from 'mongoose';

const QuestionSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    questionNumber: { type: Number, required: true },
    questionText: { type: String, required: true },
    sourceDocId: { type: String, required: true, index: true },
    sourceDocTitle: { type: String, default: '' },
    pageNumber: { type: Number, required: true },
    chapter: { type: String, default: '' },
    topic: { type: String, default: '' },
    subject: { type: String, default: '' },
    sourceAnswer: { type: String, default: null },
    aiExplanation: { type: String, default: '' },
    isAiGeneratedExplanation: { type: Boolean, default: false },
    importance: {
      type: String,
      enum: ['High', 'Medium', 'Low'],
      default: 'Medium',
    },
    importanceReason: { type: String, default: '' },
    kind: {
      type: String,
      enum: ['extracted', 'repeated', 'exam-oriented', 'generated'],
      default: 'extracted',
    },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

export const QuestionModel =
  mongoose.models.Question ||
  mongoose.model('Question', QuestionSchema, 'questions');