import mongoose, { Schema } from 'mongoose';

const AppSettingsSchema = new Schema(
  {
    studentName: { type: String, default: '' },
    targetExam: { type: String, default: '' },
    storageLimitMb: { type: Number, default: 500 },
    autoIndexOnUpload: { type: Boolean, default: true },
    defaultReaderMode: {
      type: String,
      enum: ['smart', 'native'],
      default: 'smart',
    },
    defaultZoom: { type: Number, default: 1.15 },
  },
  {
    versionKey: false,
    timestamps: false,
  }
);

export const AppSettingsModel =
  mongoose.models.AppSettings ||
  mongoose.model('AppSettings', AppSettingsSchema, 'appSettings');