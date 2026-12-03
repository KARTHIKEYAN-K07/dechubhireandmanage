import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'crypto';
import { google, calendar_v3 } from 'googleapis';
import { GoogleCalendarCredential } from '../models/GoogleCalendarCredential';
import { GoogleCalendarOAuthState } from '../models/GoogleCalendarOAuthState';
import { env } from '../config/env';
import { AppError } from '../utils/response';

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const STATE_TTL_MS = 10 * 60 * 1000;

function oauthClient() {
  if (!env.GOOGLE_CALENDAR_CALLBACK_URL || env.GOOGLE_CALENDAR_CALLBACK_URL === 'https://localhost/') {
    throw new AppError('Google Calendar callback URL is not configured.', 503, 'GOOGLE_CALENDAR_NOT_CONFIGURED');
  }
  return new google.auth.OAuth2(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_CALENDAR_CALLBACK_URL);
}

function encryptionKey(): Buffer {
  const key = Buffer.from(env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) {
    throw new AppError('Google Calendar token encryption key must be a base64-encoded 32-byte key.', 503, 'GOOGLE_CALENDAR_NOT_CONFIGURED');
  }
  return key;
}

function encryptToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    refreshTokenCiphertext: ciphertext.toString('base64'),
    refreshTokenIv: iv.toString('base64'),
    refreshTokenAuthTag: cipher.getAuthTag().toString('base64'),
  };
}

function decryptToken(credential: {
  refreshTokenCiphertext: string;
  refreshTokenIv: string;
  refreshTokenAuthTag: string;
}): string {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(credential.refreshTokenIv, 'base64'));
  decipher.setAuthTag(Buffer.from(credential.refreshTokenAuthTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(credential.refreshTokenCiphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export async function createGoogleCalendarAuthorizationUrl(adminEmail: string): Promise<string> {
  const client = oauthClient();
  encryptionKey();
  const state = randomBytes(32).toString('hex');
  await GoogleCalendarOAuthState.create({
    stateHash: createHash('sha256').update(state).digest('hex'),
    adminEmail,
    expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [CALENDAR_SCOPE, 'openid', 'email', 'profile'],
    state,
  });
}

export async function completeGoogleCalendarAuthorization(code: string, state: string): Promise<void> {
  const stateHash = createHash('sha256').update(state).digest('hex');
  const stateRecord = await GoogleCalendarOAuthState.findOneAndDelete({ stateHash, expiresAt: { $gt: new Date() } });
  if (!stateRecord) throw new AppError('Google Calendar authorization expired. Start the connection again.', 400, 'INVALID_OAUTH_STATE');

  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const profile = await google.oauth2({ version: 'v2', auth: client }).userinfo.get();
  const connectedEmail = profile.data.email?.trim().toLowerCase();
  if (!connectedEmail) throw new AppError('Google did not return the calendar account email.', 400, 'GOOGLE_PROFILE_MISSING');
  const previous = await GoogleCalendarCredential.findOne({ key: 'primary' });
  const refreshToken = tokens.refresh_token
    || (previous?.connectedEmail === connectedEmail ? decryptToken(previous) : null);
  if (!refreshToken) {
    throw new AppError('Google did not provide offline access. Reconnect and approve Calendar access.', 400, 'GOOGLE_REFRESH_TOKEN_MISSING');
  }

  await GoogleCalendarCredential.findOneAndUpdate(
    { key: 'primary' },
    { $set: { ...encryptToken(refreshToken), connectedEmail } },
    { upsert: true, new: true, runValidators: true },
  );
}

export async function getGoogleCalendarConnection(): Promise<{ connected: boolean; email: string | null }> {
  encryptionKey();
  const credential = await GoogleCalendarCredential.findOne({ key: 'primary' }).select('connectedEmail').lean();
  return { connected: Boolean(credential), email: credential?.connectedEmail ?? null };
}

async function getCalendarApi() {
  const credential = await GoogleCalendarCredential.findOne({ key: 'primary' });
  if (!credential) throw new AppError('Google Calendar is not connected. Ask a Dechub admin to connect the calendar.', 503, 'GOOGLE_CALENDAR_NOT_CONNECTED');
  const client = oauthClient();
  client.setCredentials({ refresh_token: decryptToken(credential) });
  return google.calendar({ version: 'v3', auth: client });
}

function meetUrl(event: calendar_v3.Schema$Event): string | null {
  return event.hangoutLink
    || event.conferenceData?.entryPoints?.find(entry => entry.entryPointType === 'video')?.uri
    || null;
}

export async function createDemoCalendarEvent(input: {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  startAt: Date;
}): Promise<{ eventId: string; meetUrl: string }> {
  const calendar = await getCalendarApi();
  const endAt = new Date(input.startAt.getTime() + 30 * 60 * 1000);
  let event: calendar_v3.Schema$Event;
  try {
    const inserted = await calendar.events.insert({
      calendarId: 'primary',
      conferenceDataVersion: 1,
      sendUpdates: 'none',
      requestBody: {
        id: input.id,
        summary: `${input.firstName} x Prasanna | Bridge Demo`,
        description: 'A 30-minute Bridge walkthrough.',
        start: { dateTime: input.startAt.toISOString(), timeZone: 'Asia/Kolkata' },
        end: { dateTime: endAt.toISOString(), timeZone: 'Asia/Kolkata' },
        attendees: [{ email: input.email }],
        conferenceData: {
          createRequest: {
            requestId: randomUUID(),
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      },
    });
    event = inserted.data;
  } catch (error) {
    if ((error as { code?: number }).code !== 409) throw error;
    event = (await calendar.events.get({ calendarId: 'primary', eventId: input.id })).data;
  }
  const eventId = event.id || input.id;
  for (let attempt = 0; attempt < 8 && !meetUrl(event); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 750));
    const refreshed = await calendar.events.get({ calendarId: 'primary', eventId });
    event = refreshed.data;
  }

  const url = meetUrl(event);
  if (!url) {
    await calendar.events.delete({ calendarId: 'primary', eventId, sendUpdates: 'none' });
    throw new AppError('Google Calendar could not generate a Meet link. Please try another slot or contact support.', 502, 'GOOGLE_MEET_LINK_MISSING');
  }
  return { eventId, meetUrl: url };
}

export async function updateDemoCalendarEvent(eventId: string, startAt: Date): Promise<void> {
  const calendar = await getCalendarApi();
  await calendar.events.patch({
    calendarId: 'primary',
    eventId,
    sendUpdates: 'none',
    requestBody: {
      start: { dateTime: startAt.toISOString(), timeZone: 'Asia/Kolkata' },
      end: { dateTime: new Date(startAt.getTime() + 30 * 60 * 1000).toISOString(), timeZone: 'Asia/Kolkata' },
    },
  });
}

export async function deleteDemoCalendarEvent(eventId: string): Promise<void> {
  const calendar = await getCalendarApi();
  try {
    await calendar.events.delete({ calendarId: 'primary', eventId, sendUpdates: 'none' });
  } catch (error) {
    if ((error as { code?: number }).code === 404 || (error as { code?: number }).code === 410) return;
    throw error;
  }
}
