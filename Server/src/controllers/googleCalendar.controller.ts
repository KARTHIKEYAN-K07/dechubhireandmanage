import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { createGoogleCalendarAuthorizationUrl, completeGoogleCalendarAuthorization, getGoogleCalendarConnection } from '../services/googleCalendar.service';
import { env } from '../config/env';
import { AppError, ok } from '../utils/response';

export async function beginGoogleCalendarConnection(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const url = await createGoogleCalendarAuthorizationUrl(req.user!.email);
    ok(res, { url });
  } catch (error) { next(error); }
}

export async function googleCalendarConnectionStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try { ok(res, await getGoogleCalendarConnection()); }
  catch (error) { next(error); }
}

export async function googleCalendarOAuthCallback(req: Request, res: Response): Promise<void> {
  try {
    if (typeof req.query.error === 'string') {
      res.redirect(`${env.CLIENT_URL}/admin/talent-requests?calendarError=GOOGLE_AUTH_DENIED`);
      return;
    }
    const query = z.object({ code: z.string().min(1), state: z.string().length(64) }).parse(req.query);
    await completeGoogleCalendarAuthorization(query.code, query.state);
    res.redirect(`${env.CLIENT_URL}/admin/talent-requests?calendarConnected=1`);
  } catch (error) {
    if (error instanceof AppError) {
      res.redirect(`${env.CLIENT_URL}/admin/talent-requests?calendarError=${encodeURIComponent(error.code)}`);
      return;
    }
    res.redirect(`${env.CLIENT_URL}/admin/talent-requests?calendarError=GOOGLE_AUTH_FAILED`);
  }
}
