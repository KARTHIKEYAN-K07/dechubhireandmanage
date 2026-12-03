import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  stateHash: { type: String, required: true, unique: true },
  adminEmail: { type: String, required: true, lowercase: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GoogleCalendarOAuthState = mongoose.model('GoogleCalendarOAuthState', schema);
