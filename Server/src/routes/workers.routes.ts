import {createLandingRequirement,generateLandingBrief} from '../controllers/landingRequirement.controller';
import { Router } from 'express';
import {
  listWorkers,
  getMarketplaceTalent,
  getMarketplaceTalentProfile,
  getClientMarketplaceTalentProfile,
  downloadMarketplaceTalentResume,
  createMarketplaceOrderDraft,
  createMarketplaceTalentRequest,
  getMarketplaceTalentRequestSignupPrefill,
  inviteWorker,
  getWorker,
  terminateWorker,
  resendInvite,
  getDashboardStats,
} from '../controllers/workers.controller';
import { requireAuth, softAuth } from '../middleware/auth.middleware';
import rateLimit from 'express-rate-limit';

const router = Router();

const inviteLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,  // 1 hour
  max: 30,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many invites sent' } },
});

// ── Workers ────────────────────────────────────────────────────────────────────
router.get  ('/marketplace',      getMarketplaceTalent);
router.post('/marketplace/landing-requirements/brief',rateLimit({windowMs:15*60*1000,max:10,standardHeaders:true,legacyHeaders:false,message:{success:false,error:{code:'AI_RATE_LIMITED',message:'Too many brief requests. Please try again later.'}}}),generateLandingBrief);
router.post('/marketplace/landing-requirements',rateLimit({windowMs:15*60*1000,max:10,standardHeaders:true,legacyHeaders:false,message:{success:false,error:{code:'RATE_LIMITED',message:'Too many requests. Please try again later.'}}}),createLandingRequirement);
router.post ('/marketplace/talent-requests', softAuth, createMarketplaceTalentRequest);
router.get  ('/marketplace/talent-requests/:id/signup-prefill', getMarketplaceTalentRequestSignupPrefill);
router.get('/marketplace/:id/client-profile', requireAuth, getClientMarketplaceTalentProfile);
router.get('/marketplace/:id/resume', requireAuth, downloadMarketplaceTalentResume);
router.get  ('/marketplace/:id',   getMarketplaceTalentProfile);
router.post ('/marketplace/:id/order-drafts', softAuth, createMarketplaceOrderDraft);
// All routes below this point require auth.
router.use(requireAuth);
router.get  ('/',                listWorkers);
router.post ('/', inviteLimiter, inviteWorker);
router.get  ('/:id',             getWorker);
router.post ('/:id/terminate',   terminateWorker);
router.post ('/:id/resend-invite', resendInvite);

export default router;

// ── Dashboard stats route (separate router export) ────────────────────────────
export const dashboardRouter = Router();
dashboardRouter.use(requireAuth);
dashboardRouter.get('/stats', getDashboardStats);
