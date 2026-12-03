import { createHash, randomUUID } from 'crypto';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { storageOwnerFolder } from '../utils/storageOwnerFolder';
import { AppError } from '../utils/response';

export const VERIFICATION_MAX_BYTES = 2 * 1024 * 1024;
export interface VerificationFile { bucket: string; path: string; fileName: string; mimeType: string; size: number; sha256: string }
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
async function request(operation: 'bucket lookup' | 'upload' | 'download' | 'delete', endpoint: string, init: RequestInit = {}) {
  const url = env.SUPABASE_URL.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_SECRET_KEY.trim();
  if (!url || !secret) {
    logger.error('Verification storage configuration is missing', { operation, missingUrl: !url, missingSecret: !secret });
    throw new AppError('Verification storage is not configured.', 503, 'STORAGE_UNAVAILABLE');
  }
  let response: Response;
  try {
    response = await fetch(`${url}/storage/v1/${endpoint}`, { ...init, headers: { apikey: secret, ...(secret.startsWith('eyJ') ? { Authorization: `Bearer ${secret}` } : {}), ...init.headers }, signal: AbortSignal.timeout(30000) });
  } catch (error) {
    const cause = error instanceof Error ? (error as Error & { cause?: { code?: string } }).cause : undefined;
    logger.error('Verification storage connection failed', {
      operation,
      networkCode: cause?.code,
      timedOut: error instanceof Error && error.name === 'TimeoutError',
    });
    throw new AppError('Verification storage is unavailable. Please try again.', 502, 'STORAGE_UNAVAILABLE');
  }
  if (!response.ok) {
    logger.error('Verification storage request rejected', { operation, upstreamStatus: response.status });
    await response.body?.cancel().catch(() => undefined);
    throw new AppError('Verification storage is unavailable. Please try again.', 502, 'STORAGE_UNAVAILABLE');
  }
  return response;
}
async function requirePrivate(bucket: string) {
  const response = await request('bucket lookup', `bucket/${encodeURIComponent(bucket)}`);
  if ((await response.json() as { public?: boolean }).public !== false) throw new AppError('KYC and KYB buckets must be private.', 503, 'PRIVATE_BUCKET_REQUIRED');
}
const objectPath = (file: VerificationFile) => [file.bucket, ...file.path.split('/')].map(encodeURIComponent).join('/');
export function validateVerificationFile(file: Express.Multer.File) {
  const bytes = file.buffer;
  if (!bytes?.length || bytes.length > VERIFICATION_MAX_BYTES || file.size > VERIFICATION_MAX_BYTES) throw new AppError('Each verification file must be no larger than 2 MB.', 422, 'INVALID_VERIFICATION_SIZE');
  let type: { mime: string; extension: string } | undefined;
  if (bytes.subarray(0, 5).toString() === '%PDF-') type = { mime: 'application/pdf', extension: 'pdf' };
  else if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) type = { mime: 'image/png', extension: 'png' };
  else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) type = { mime: 'image/jpeg', extension: 'jpg' };
  else if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') type = { mime: 'image/webp', extension: 'webp' };
  if (!type || !/\.(pdf|png|jpe?g|webp)$/i.test(file.originalname) || file.mimetype !== type.mime) throw new AppError('Choose a valid PDF, PNG, JPEG, or WebP document.', 422, 'INVALID_VERIFICATION_FILE');
  return type;
}
export function contractorDocumentFolder(ownerId: string, ownerName: string) {
  return verificationDocumentFolder(ownerId, ownerName, 'contractor');
}
export function verificationDocumentFolder(ownerId: string, ownerName: string, fallback: 'contractor' | 'company') {
  return storageOwnerFolder(ownerId, ownerName, fallback);
}
export async function uploadVerificationFile(file: Express.Multer.File, kind: 'contractor' | 'client', ownerId: string, docType: string, ownerName?: string): Promise<VerificationFile> {
  const type = validateVerificationFile(file);
  const bucket = (kind === 'contractor' ? env.SUPABASE_CONTRACTOR_KYC_BUCKET : env.SUPABASE_CLIENT_KYB_BUCKET).trim();
  const folder = ownerName ? verificationDocumentFolder(ownerId, ownerName, kind === 'contractor' ? 'contractor' : 'company') : ownerId;
  const document = { bucket, path: `${folder}/${docType}/${randomUUID()}.${type.extension}`, fileName: file.originalname.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(-160), mimeType: type.mime, size: file.buffer.length, sha256: digest(file.buffer) };
  await requirePrivate(bucket);
  await request('upload', `object/${objectPath(document)}`, { method: 'POST', headers: { 'Content-Type': type.mime, 'x-upsert': 'false' }, body: new Uint8Array(file.buffer) });
  return document;
}
export async function downloadVerificationFile(file: VerificationFile) {
  await requirePrivate(file.bucket);
  const response = await request('download', `object/authenticated/${objectPath(file)}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length !== file.size || digest(bytes) !== file.sha256) throw new AppError('Verification document integrity check failed.', 502, 'INVALID_STORED_DOCUMENT');
  return bytes;
}
export async function removeVerificationFile(file: VerificationFile) {
  await request('delete', `object/${encodeURIComponent(file.bucket)}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: [file.path] }) });
}
