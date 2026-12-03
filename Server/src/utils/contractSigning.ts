import { Schema } from 'mongoose';
import { z } from 'zod';
import { AppError } from './response';

export const clientTermsSchema = z.object({
  companyName: z.string().trim().min(1).max(180),
  clientName: z.string().trim().min(1).max(120),
  frequency: z.enum(['weekly', 'biweekly', 'monthly', 'on_completion']),
  serviceFee: z.number().finite().min(0).max(100000000),
});

export const talentTermsSchema = z.object({
  companyName: z.string().trim().min(1).max(180),
  jobRole: z.string().trim().min(1).max(120),
  startDate: z.string().date(),
  endDate: z.string().date(),
  workLocation: z.enum(['remote', 'hybrid', 'onsite']),
  timeZone: z.string().trim().min(1).max(80),
  conditions: z.string().trim().min(1).max(6000).optional(),
}).refine(terms => terms.startDate <= terms.endDate, { path: ['endDate'], message: 'End date must be on or after start date.' });

const signatureSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  method: z.enum(['drawn', 'uploaded']),
  image: z.string().max(270000),
  agreements: z.array(z.literal(true)).min(1).max(4),
});
export type ContractSignature = z.infer<typeof signatureSchema> & {
  signedAt: Date;
  email: string;
  version: string;
};
export const storedSignatureSchema = new Schema({
  fullName: String, method: String, image: String, agreements: [Boolean],
  signedAt: Date, email: String, version: String,
}, { _id: false });

export function readContractSignature(input: unknown, required: boolean, agreementCount: number, email: string, version: string): ContractSignature | undefined {
  if (!input && !required) return undefined;
  const parsed = signatureSchema.safeParse(input);
  if (!parsed.success || parsed.data.agreements.length !== agreementCount) {
    throw new AppError('Enter your full name, add your signature, and agree to all contract terms.', 422, 'SIGNATURE_REQUIRED');
  }
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(parsed.data.image);
  const bytes = match ? Buffer.from(match[2], 'base64') : null;
  const valid = bytes && bytes.length <= 200000 && (
    match?.[1] === 'png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  );
  if (!valid) throw new AppError('Choose a valid PNG or JPEG signature under 200 KB.', 422, 'INVALID_SIGNATURE');
  return { ...parsed.data, signedAt: new Date(), email, version };
}
