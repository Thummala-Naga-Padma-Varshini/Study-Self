import mongoose, { Schema } from 'mongoose';

const SearchHistorySchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    query: { type: String, required: true },
    timestamp: { type: String, required: true },
    resultCount: { type: Number, default: 0 },
    topTopics: { type: [String], default: [] },
  },
  { versionKey: false }
);

export const SearchHistoryModel =
  mongoose.models.SearchHistory ||
  mongoose.model('SearchHistory', SearchHistorySchema, 'searchHistory');