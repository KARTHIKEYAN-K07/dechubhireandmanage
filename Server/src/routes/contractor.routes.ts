import { updateProfileSection } from '../controllers/contractor.controller';
import { getTalentProfileDetails, updateTalentProfileDetails, uploadTalentResume, downloadTalentResume, resumeMaxBytes } from '../controllers/talentProfileDetails.controller';
import {listRequestTalentContracts,acceptRequestTalentContract} from '../controllers/requestTalentContract.controller';
import {workUpdateOptions,listWorkUpdates,saveWorkUpdate,workUpdateFile} from '../controllers/workUpdates.controller';
import {listITAccessChats,getITAccessChat,postITAccessChat} from '../controllers/itAccessChat.controller';
import {getMonthlyInvoiceEligibility} from '../controllers/contractor.controller';
import {equipmentDeliveryFile,readEquipmentDelivery,updateEquipmentDelivery,confirmEquipmentDelivery,respondEquipmentReturn} from '../controllers/equipmentDelivery.controller';
import {createEquipmentRequest,listContractorEquipment} from '../controllers/equipmentRequests.controller';
import {requestITAccess} from '../controllers/itAccessRequests.controller';
import rateLimit from 'express-rate-limit';
import {downloadContractorPaymentProof,contractorPaymentProofInfo,approveContractorPayment} from '../controllers/contractorPaymentProof.controller';
import { listTeamMessages, sendTeamMessage, downloadTeamAttachment } from '../controllers/projectTeamMessages.controller';
import { listTaskMessages, postTaskMessage, taskAttachment, downloadAssignmentAttachment } from '../controllers/taskMessages.controller';
import { AppError as TaskUploadError } from '../utils/response';
import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { requireContractorAuth } from '../middleware/contractorAuth.middleware';
import { profileImageUpload } from '../middleware/upload.middleware';
import { downloadMyVerificationDocument, listMyVerificationDocuments, replaceMyVerificationDocuments } from '../controllers/contractorVerification.controller';
import {
  verifyToken,
  setPassword,
  selfSignup,
  savePersonalDetails,
  uploadKyc,
  saveBankDetails,
  updateSkills,
  uploadProfileAsset,
  updateProfile,
  getMyContract,
  getSigningUrl,
  signMyContract,
  rejectMyContract,
  docusignWebhook,
  getMe,
  listMyNotifications,
  markNotificationRead,

  getMyInvoices,
} from '../controllers/contractor.controller';
import { acceptWorkerProjectContract, listWorkerProjects, listWorkerProjectTasks, } from '../controllers/projects.controller';

const router = Router();

// ── KYC file upload config ────────────────────────────────────────────────────

const kycUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 3, fields: 2 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(jpeg|jpg|png|webp|pdf)$/i;
    if (allowed.test(path.extname(file.originalname))) cb(null, true);
    else cb(new Error('Only JPG, PNG, and PDF files are allowed'));
  },
}).fields([
  { name: 'idFront', maxCount: 1 },
  { name: 'idBack',  maxCount: 1 },
  { name: 'selfie',  maxCount: 1 },
]);

// ── Public routes (no auth needed) ───────────────────────────────────────────

router.get ('/verify-token/:token', verifyToken);
router.post('/set-password',        setPassword);
router.post('/self-signup',         selfSignup);

// ── DocuSign webhook (signed by DocuSign, not by user JWT) ───────────────────
router.post('/docusign/webhook', docusignWebhook);

// ── Protected routes (contractor JWT required) ───────────────────────────────

router.use(requireContractorAuth);
router.get('/request-contracts',listRequestTalentContracts);
router.post('/request-contracts/:id/accept',acceptRequestTalentContract);
router.get('/work-updates/options',workUpdateOptions);
router.get('/work-updates',listWorkUpdates);
router.get('/work-updates/:id/files/:fileId',workUpdateFile);
const workFiles=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:5,fields:1}}).array('files',5);
const workUpload=(req:any,res:any,next:any)=>workFiles(req,res,(error:any)=>next(error?new TaskUploadError('Choose up to five files, 25 MB total.',422,'INVALID_WORK_FILES'):undefined));
router.post('/work-updates',rateLimit({windowMs:60000,max:15}),workUpload,saveWorkUpdate);
router.post('/work-updates/:id',rateLimit({windowMs:60000,max:15}),workUpload,saveWorkUpdate);
router.get('/it-access-requests',listITAccessChats);
router.get('/it-access-requests/:requestId',getITAccessChat);
router.post('/it-access-requests/:requestId/messages',rateLimit({windowMs:60000,max:30}),postITAccessChat);
router.get('/equipment-requests',listContractorEquipment);
router.get('/equipment-requests/:id/delivery-file',equipmentDeliveryFile('contractor'));
router.post('/equipment-requests/:id/delivery-read',readEquipmentDelivery('contractor'));
router.post('/equipment-requests/:id/delivery-confirm',confirmEquipmentDelivery);
router.post('/equipment-requests/:id/return-response',respondEquipmentReturn);
router.post('/equipment-requests',rateLimit({windowMs:60*60*1000,max:10,keyGenerator:req=>req.worker!.sub,message:{success:false,error:{message:'Too many equipment requests. Please try again later.'}}}),createEquipmentRequest);

// Onboarding
router.post('/onboarding/personal-details', savePersonalDetails);
router.post('/onboarding/kyc',              kycUpload, uploadKyc);
router.post('/onboarding/bank-details',     saveBankDetails);
router.put ('/me/skills',                   updateSkills);
router.post('/me/profile/assets',           profileImageUpload.single('image'), uploadProfileAsset);
router.put ('/me/profile',                  updateProfile);
router.patch('/me/profile', updateProfileSection);
router.get('/me/profile/details', getTalentProfileDetails);
router.patch('/me/profile/details', updateTalentProfileDetails);
router.get('/me/profile/resume', downloadTalentResume);
const resumeUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: resumeMaxBytes, files: 1, fields: 0 } }).single('resume');
router.put('/me/profile/resume', rateLimit({ windowMs: 60_000, max: 10, keyGenerator: req => req.worker!.sub }),
  (req, res, next) => resumeUpload(req, res, error => next(error
    ? new TaskUploadError('Choose a PDF résumé up to 2 MB.', 422, 'INVALID_RESUME')
    : undefined)), uploadTalentResume);
router.get('/me/verification-documents', listMyVerificationDocuments);
router.get('/me/verification-documents/:field', downloadMyVerificationDocument);
router.patch('/me/verification-documents', rateLimit({ windowMs: 60_000, max: 10, keyGenerator: req => req.worker!.sub }),
  (req, res, next) => kycUpload(req, res, error => next(error
    ? new TaskUploadError('Choose PDF, PNG, JPEG, or WebP files up to 2 MB each.', 422, 'INVALID_VERIFICATION_FILE')
    : undefined)), replaceMyVerificationDocuments);

// Contract + signing
router.get ('/contract',             getMyContract);
router.post('/contract/sign',        signMyContract);
router.post('/contract/reject',      rejectMyContract);
router.post('/contract/signing-url', getSigningUrl);

// Project delivery workspace
router.get('/projects', listWorkerProjects);
router.post('/projects/:id/it-access-requests',rateLimit({windowMs:60*60*1000,max:10,keyGenerator:req=>req.worker!.sub,message:{success:false,error:{message:'Too many IT access requests. Please try again later.'}}}),requestITAccess);
router.post('/projects/:id/accept-contract', acceptWorkerProjectContract);
router.post('/projects/:id/complete', (_req,res) => { res.status(403).json({error:{message:'The client must approve your assigned tasks to complete delivery.'}}); });
router.get('/projects/:id/tasks', listWorkerProjectTasks);
router.patch('/project-tasks/:taskId', (_req,res) => { res.status(403).json({error:{message:'Submit work for client review instead of changing task status.'}}); });

// Dashboard
router.get('/me', getMe);
router.get('/notifications', listMyNotifications);
router.post('/notifications/:id/read', markNotificationRead);

// Invoices
router.get('/invoices/:id/payment-proof/info',contractorPaymentProofInfo);
router.post('/invoices/:id/payment-proof/approve',approveContractorPayment);
router.get('/invoices/:id/payment-proof',downloadContractorPaymentProof);
router.get('/invoices/eligibility',getMonthlyInvoiceEligibility);
router.get ('/invoices',       getMyInvoices);
router.post('/invoices', (_req,res)=>{res.status(403).json({success:false,message:'Talent invoice submission is disabled.',code:'INVOICE_SUBMISSION_DISABLED'});});

const taskFileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 2 } }).single('attachment');
router.get('/project-tasks/:taskId/messages', listTaskMessages);
router.post('/project-tasks/:taskId/messages', (req,res,next)=>taskFileUpload(req,res,error=>next(error?new TaskUploadError('Choose one file up to 10 MB.',422,'INVALID_ATTACHMENT'):undefined)), postTaskMessage);
router.get('/project-tasks/:taskId/messages/:messageId/file', taskAttachment);

router.get('/projects/:id/team/:workerId/messages', listTeamMessages);
router.post('/projects/:id/team/:workerId/messages', (req,res,next)=>taskFileUpload(req,res,error=>next(error?new TaskUploadError('Choose one file up to 10 MB.',422,'INVALID_ATTACHMENT'):undefined)), sendTeamMessage);
router.get('/projects/:id/team/:workerId/messages/:messageId/file', downloadTeamAttachment);
router.get('/projects/:id/client/messages', listTeamMessages);
router.post('/projects/:id/client/messages', (req,res,next)=>taskFileUpload(req,res,error=>next(error?new TaskUploadError('Choose one file up to 10 MB.',422,'INVALID_ATTACHMENT'):undefined)), sendTeamMessage);
router.get('/projects/:id/client/messages/:messageId/file', downloadTeamAttachment);
router.get('/project-tasks/:taskId/attachment',downloadAssignmentAttachment);
export default router;
