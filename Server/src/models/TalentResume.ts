import { model, Schema } from 'mongoose';

export const TalentResume = model('TalentResume', new Schema({
  _id: { type: Schema.Types.ObjectId, required: true },
  fileName: { type: String, required: true },
  bytes: { type: Buffer, required: true, select: false },
}, { timestamps: true }));
