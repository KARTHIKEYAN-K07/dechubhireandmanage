import { parseTalentProfile } from '../utils/talentProfileValidation';
import { notifyAdminProfileCompletion } from '../services/adminActivityEmail.service';
import type { NextFunction, Request, Response } from 'express';
import { TalentResume as resume } from '../models/TalentResume';
import { z } from 'zod';
import { Worker } from '../models/Worker';
import { AppError, Errors, ok } from '../utils/response';

const text = z.string().trim().max(200);
const notes = z.string().trim().max(2000);
const link = z.union([z.literal(''), z.string().trim().max(500).url().refine(value => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS link')]);
const date = z.union([z.literal(''), z.string().date()]);
const sections = {
  experience: z.array(z.object({ company: text, designation: text, duration: text, responsibilities: notes, achievements: notes })).max(20),
  education: z.array(z.object({ degree: text, institution: text, specialization: text, graduationYear: z.string().regex(/^(?:\d{4})?$/) })).max(20),
  certifications: z.array(z.object({ name: text, issuer: text, credentialLink: link, expiryDate: date })).max(20),
  languages: z.array(z.object({ language: z.string().trim().min(1).max(50), proficiency: z.enum(['', 'Basic', 'Conversational', 'Professional', 'Fluent', 'Native']) })).max(8),
  preferences: z.object({
    location: z.enum(['', 'Remote', 'Hybrid', 'On-site']),
    employment: z.enum(['', 'Full-time', 'Part-time']),
  }),
  availability: z.object({
    joiningDate: date.optional(), noticePeriod: text, workingHours: text, weeklyAvailability: text,
    currency: z.string().regex(/^(?:[A-Z]{3})?$/),
  }),
  social: z.object({ linkedin: link, github: link, behance: link, dribbble: link, website: link, other: link.optional() }),
};
const details = z.object(sections).partial().strict();
export type TalentProfileDetails = z.infer<typeof details>;
export const resumeMaxBytes = 2 * 1024 * 1024;

export async function getTalentProfileDetails(req: Request, res: Response, next: NextFunction) {
  try {
    const workerId = req.worker!.sub;
    const [worker, cv] = await Promise.all([
      Worker.findById(workerId).select('talentProfileDetails phone contractorProfile.languages').lean(),
      resume.findById(workerId).select('fileName').lean(),
    ]);
    if (!worker) throw Errors.NotFound('Talent');
    res.setHeader('Cache-Control', 'no-store');
    const saved = worker.talentProfileDetails ?? {};
    const proficiencies = new Map(saved.languages?.map(row => [row.language.toLowerCase(), row.proficiency]));
    const languages = (worker.contractorProfile?.languages ?? []).map(language => ({
      language, proficiency: proficiencies.get(language.toLowerCase()) ?? '',
    }));
    ok(res, { details: { ...saved, languages }, phone: worker.phone, resumeName: cv?.fileName ?? null });
  } catch (error) { next(error); }
}

export async function updateTalentProfileDetails(req: Request, res: Response, next: NextFunction) {
  try {
    const input = parseTalentProfile(details.extend({ phone: z.string().trim().regex(/^(?:[+\d][\d(). -]{5,29})?$/, 'Enter a valid contact number').optional() }), req.body);
    const { phone, ...profile } = input;
    const updates: Record<string, unknown> = Object.fromEntries(Object.entries(profile).map(([key, value]) => [`talentProfileDetails.${key}`, value]));
    if (phone !== undefined) updates.phone = phone || null;
    if (profile.languages) {
      updates['contractorProfile.languages'] = profile.languages.map(row => row.language);
    }
    const worker = await Worker.findOneAndUpdate(
      { _id: req.worker!.sub, status: { $ne: 'terminated' } },
      { $set: updates },
      { new: true },
    ).select('talentProfileDetails phone').lean();
    if (!worker) throw Errors.NotFound('Talent');
    notifyAdminProfileCompletion('contractor', req.worker!.sub);
    ok(res, { details: worker.talentProfileDetails ?? {}, phone: worker.phone });
  } catch (error) { next(error); }
}

export async function uploadTalentResume(req: Request, res: Response, next: NextFunction) {
  try {
    const file = req.file;
    if (!file || file.size > resumeMaxBytes || file.mimetype !== 'application/pdf' || !/\.pdf$/i.test(file.originalname) || file.buffer.subarray(0, 5).toString() !== '%PDF-') {
      throw new AppError('Choose a PDF résumé up to 2 MB.', 422, 'INVALID_RESUME');
    }
    const worker = await Worker.exists({ _id: req.worker!.sub, status: { $ne: 'terminated' } });
    if (!worker) throw Errors.Forbidden();
    const fileName = file.originalname.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(-160);
    await resume.updateOne({ _id: req.worker!.sub }, { $set: { fileName, bytes: file.buffer } }, { upsert: true });
    notifyAdminProfileCompletion('contractor', req.worker!.sub);
    ok(res, { fileName });
  } catch (error) { next(error); }
}

export async function downloadTalentResume(req: Request, res: Response, next: NextFunction) {
  try {
    const cv = await resume.findById(req.worker!.sub).select('+bytes');
    if (!cv) throw Errors.NotFound('Résumé');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('application/pdf').attachment(cv.fileName).send(cv.bytes);
  } catch (error) { next(error); }
}
