import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  key: { type: String, required: true, unique: true, default: 'primary' },
  refreshTokenCiphertext: { type: String, required: true },
  refreshTokenIv: { type: String, required: true },
  refreshTokenAuthTag: { type: String, required: true },
  connectedEmail: { type: String, required: true, lowercase: true },
}, { timestamps: true });

export const GoogleCalendarCredential = mongoose.model('GoogleCalendarCredential', schema);
