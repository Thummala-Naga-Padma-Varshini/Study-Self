import mongoose, { Schema } from 'mongoose';

const AnnotationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    docId: { type: String, required: true, index: true },
    docTitle: { type: String, default: '' },
    pageNumber: { type: Number, required: true },
    quote: { type: String, default: '' },
    note: { type: String, default: '' },
    color: {
      type: String,
      enum: ['sage', 'amber', 'sky', 'lavender'],
      default: 'sage',
    },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

export const AnnotationModel =
  mongoose.models.Annotation ||
  mongoose.model('Annotation', AnnotationSchema, 'annotations');