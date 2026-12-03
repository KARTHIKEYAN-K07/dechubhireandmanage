import { clientTermsSchema, readContractSignature } from '../utils/contractSigning';
import {sendProjectEquipmentCompletionEmail} from '../services/projectEquipmentCompletionEmail.service';
import { uploadTaskAttachmentFile, removeTaskAttachmentFile } from '../services/taskAttachment.service';
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { Company } from '../models/Company';
import { CompanyAuth } from '../models/CompanyAuth';
import { CompanyNotification } from '../models/CompanyNotification';
import { ContractorNotification } from '../models/ContractorNotification';
import { Project } from '../models/Project';
import { ProjectTask } from '../models/ProjectTask';
import { TalentRequest } from '../models/TalentRequest';
import { DemoBooking } from '../models/DemoBooking';
import { Worker } from '../models/Worker';
import { env } from '../config/env';
import { AppError, Errors, created, ok } from '../utils/response';
import { dashboardEmailLink, queueAdminDashboardEmail as sendAdminEmail, queueEmail as sendEmail } from '../utils/email';
import { logger } from '../utils/logger';

const teamMemberSchema = z.object({
  agreedAmount: z.number().finite().positive().optional(),
  workerId: z.string().trim().min(1),
  role: z.string().trim().min(2).max(120),
});

const projectSchema = z.object({
  draftId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
  manualTalentContracts:z.boolean().default(false),
  talentRequestId: z.string().trim().min(1).optional(),
  companyId: z.string().trim().min(1).optional(),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(1),
  scope: z.string().trim().min(1),
  budget: z.coerce.number().min(0),
  currency: z.enum(['USD', 'INR', 'AED']),
  paymentTerms: z.string().trim().max(1200).default(''),
  clientTerms: clientTermsSchema.optional(),
  startDate: z.string().datetime().optional().nullable(),
  targetEndDate: z.string().datetime().optional().nullable(),
  deliverables: z.array(z.string().trim().min(1).max(600)).max(50).default([]),
  teamMembers: z.array(teamMemberSchema).min(1,'Select at least one talent for this project.').max(20),
}).refine((value) => Boolean(value.talentRequestId || value.companyId), {
  message: 'A talent request or company is required.',
  path: ['companyId'],
});

const taskSchema = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().max(5000).default(''),
  assigneeWorkerIds: z.array(z.string().trim().min(1)).min(1).max(20),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  dueDate: z.string().datetime().optional().nullable(),
});

function getAdminEmails(): string[] {
  return env.DECHUB_ADMIN_EMAILS.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);
}

async function getCompanyForUser(userId: string) {
  const account = await CompanyAuth.findById(userId).select('companyId');
  const company = account?.companyId ? await Company.findById(account.companyId) : await Company.findOne({ ownerId: userId });
  if (!company) throw Errors.NotFound('Company');
  return company;
}

async function getWorkerFromRequest(req: Request) {
  const workerId = req.worker?.sub;
  if (!workerId) throw Errors.Unauthorized();
  const worker = await Worker.findById(workerId);
  if (!worker) throw Errors.NotFound('Team member');
  return worker;
}

function projectActionUrl(projectId: string): string {
  return `/dashboard?tab=projects&project=${projectId}`;
}

async function notifyWorkers(project: InstanceType<typeof Project>, title: string, message: string, destination?: string): Promise<void> {
  const actionUrl = destination ?? `/talent/dashboard?tab=projects&project=${project._id}`;
  await ContractorNotification.insertMany(project.teamMembers.map((member) => ({
    workerId: member.workerId,
    type: 'general',
    title,
    message,
    actionUrl,
  })));

  const workers = await Worker.find({ _id: { $in: project.teamMembers.map((member) => member.workerId) } }).select('email firstName');
  await Promise.allSettled(workers.map((worker) => sendEmail(
    worker.email,
    title,
    `<p>Hi ${worker.firstName},</p><p>${message}</p><p>Open Dechub-Bridge to view your project and assigned tasks.</p>${dashboardEmailLink(actionUrl, 'Open talent dashboard')}`,
  )));
}



function serializeProject(project: InstanceType<typeof Project>) {
  const {clientSignature, talentSignatures, ...visible} = project.toObject();
  return visible;
}

async function serializeCompanyProjects(projects: Array<InstanceType<typeof Project>>) {
  const workerIds = [...new Set(projects.flatMap((project) => project.teamMembers.map((member) => member.workerId.toString())))];
  const projectIds = projects.map((project) => project._id);
  const requestIds = projects.flatMap(project => project.talentRequestId ? [project.talentRequestId] : []);
  const [workers, tasks, requests] = await Promise.all([
    Worker.find({ _id: { $in: workerIds } }).select('firstName lastName email country track kycStatus status lastLoginAt'),
    ProjectTask.find({ projectId: { $in: projectIds } }).select('projectId assigneeWorkerIds status'),
    TalentRequest.find({ _id: { $in: requestIds }, companyId: { $in: projects.map(project => project.companyId) } }).select('companyId expectedStartDate expectedEndDate'),
  ]);
  const workersById = new Map(workers.map((worker) => [worker._id.toString(), worker]));
  const requestsById = new Map(requests.map(request => [`${request.companyId}:${request._id}`, request]));

  return projects.map((project) => {
    const request = requestsById.get(`${project.companyId}:${project.talentRequestId}`);
    const projectTasks = tasks.filter((task) => task.projectId.toString() === project._id.toString());
    return {
      ...serializeProject(project),
      teamMembers: project.teamMembers.map(member => ({ workerId: member.workerId, role: member.role })),
      startDate: project.startDate ?? request?.expectedStartDate ?? null,
      targetEndDate: project.targetEndDate ?? request?.expectedEndDate ?? null,
      teamAccess: project.teamMembers.map((member) => {
        const worker = workersById.get(member.workerId.toString());
        const memberTasks = projectTasks.filter((task) => task.assigneeWorkerIds.some((workerId) => workerId.toString() === member.workerId.toString()));
        return {
          workerId: member.workerId.toString(),
          role: member.role,
          name: worker ? `${worker.firstName} ${worker.lastName}` : 'Delivery team member',
          firstName: worker?.firstName,
          lastName: worker?.lastName,
          country: worker?.country,
          track: worker?.track,
          kycStatus: worker?.kycStatus,
          email: worker?.email ?? '',
          accountStatus: worker?.status ?? 'inactive',
          lastLoginAt: worker?.lastLoginAt ?? null,
          projectAccess: project.status === 'active' ? (project.contractorAcceptances?.some(entry => entry.workerId.toString() === member.workerId.toString()) ? 'active' : 'pending contractor acceptance') : project.status === 'contract_sent' ? 'pending client acceptance' : project.status,
          taskSummary: {
            total: memberTasks.length,
            todo: memberTasks.filter((task) => task.status === 'todo').length,
            inProgress: memberTasks.filter((task) => task.status === 'in_progress').length,
            completed: memberTasks.filter((task) => task.status === 'completed').length,
          },
        };
      }),
    };
  });
}

export async function createProject(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = projectSchema.parse(req.body);
    let companyId = data.companyId;
    let deliveryMode:'client_managed'|'bridge_managed'='client_managed';
    let talentRequestId: string | undefined;
    let startDate = data.startDate ? new Date(data.startDate) : null;
    let targetEndDate = data.targetEndDate ? new Date(data.targetEndDate) : null;

    if (data.talentRequestId) {
      const request = await TalentRequest.findById(data.talentRequestId);
      if (!request?.companyId) throw new AppError('The selected request is not linked to a signed-up company.', 400, 'COMPANY_REQUIRED');
      companyId = request.companyId.toString();
      talentRequestId = request._id.toString();
      deliveryMode=request.projectStage==='existing_project'?'client_managed':request.deliveryMode||'client_managed';
      if (request.shortlistedWorkerIds?.length && !request.clientSelectionSubmittedAt && !request.workerId) {
        throw new AppError('Wait for the client to submit their shortlist decisions before preparing the contract.', 400, 'CLIENT_SELECTION_REQUIRED');
      }
      if (request.clientSelectionSubmittedAt) {
        const acceptedIds = request.clientDecisions.filter(decision => decision.decision === 'accepted').map(decision => decision.workerId.toString());
        if (!acceptedIds.length || data.teamMembers.some(member => !acceptedIds.includes(member.workerId))) {
          throw new AppError('The project team must contain only candidates accepted by the client. Send a new shortlist if another candidate is needed.', 400, 'CLIENT_SELECTION_REQUIRED');
        }
      }
      startDate = startDate ?? request.expectedStartDate ?? null;
      targetEndDate = targetEndDate ?? request.expectedEndDate ?? null;
    }

    const company = await Company.findById(companyId);
    if (!company) throw Errors.NotFound('Client company');

    const uniqueWorkerIds = [...new Set(data.teamMembers.map((member) => member.workerId))];
    if (startDate && targetEndDate && targetEndDate < startDate) {
      throw new AppError('Project end date must be on or after its start date.', 400, 'INVALID_PROJECT_DATES');
    }
    if (uniqueWorkerIds.length !== data.teamMembers.length) throw new AppError('A team member can be added only once.', 400, 'DUPLICATE_TEAM_MEMBER');
    const workers = await Worker.find({ _id: { $in: uniqueWorkerIds }, status: { $ne: 'terminated' } }).select('_id');
    if (workers.length !== uniqueWorkerIds.length) throw new AppError('One or more selected team members are unavailable.', 400, 'INVALID_TEAM_MEMBER');

    const { draftId, ...fields } = data;
    const draftFields = {
      ...fields,
      deliveryMode,
      companyId: company._id,
      talentRequestId: talentRequestId ?? null,
      startDate,
      targetEndDate,
    };
    if (draftId) {
      const draft = await Project.findOneAndUpdate(
        { _id: draftId, companyId: company._id, talentRequestId: talentRequestId ?? null, status: 'draft' },
        { $set: draftFields, $inc: { __v: 1 } },
        { new: true, runValidators: true },
      );
      if (!draft) throw new AppError('The contract draft is no longer editable. Reload the request.', 409, 'DRAFT_CHANGED');
      ok(res, serializeProject(draft));
      return;
    }
    const project = await Project.create({
      ...draftFields,
      createdByAdminEmail: req.user!.email,
    });

    created(res, serializeProject(project));
  } catch (error) {
    if (error instanceof AppError || error instanceof z.ZodError) {
      next(error);
      return;
    }
    next(new AppError(
      `Project could not be created: ${error instanceof Error ? error.message : 'Unknown database error'}`,
      500,
      'PROJECT_CREATE_FAILED',
    ));
  }
}

export async function listAdminProjects(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter = _req.query.requestId ? {talentRequestId:z.string().regex(/^[a-f0-9]{24}$/i).parse(_req.query.requestId)} : {};
    const projects = await Project.find(filter).sort({ createdAt: -1 }).limit(200);
    ok(res, projects.map(serializeProject));
  } catch (error) { next(error); }
}

export async function sendProjectContract(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) throw Errors.NotFound('Project');
    const revision = req.body?.revision ? z.object({version:z.number().int().min(0),title:z.string().trim().min(3).max(180),description:z.string().trim().min(1),scope:z.string().trim().min(1),budget:z.number().finite().min(0),currency:z.enum(['USD','INR','AED']),paymentTerms:z.string().trim().max(1200).default(''),clientTerms:clientTermsSchema.optional(),startDate:z.coerce.date().optional(),targetEndDate:z.coerce.date().optional(),deliverables:z.array(z.string().trim().min(1).max(600)).max(50).optional()}).parse(req.body.revision) : null;
    if (project.status === 'contract_sent' && !revision) { ok(res, { ...serializeProject(project), alreadySent: true }); return; }
    if (!['draft','contract_sent','active'].includes(project.status)) throw new AppError('This project cannot have its contract resent in its current status.',409,'INVALID_PROJECT_STATUS');
    if(project.contractSentAt && !revision) throw new AppError('Open the latest contract before resending.',409,'CONTRACT_VERSION_REQUIRED');
    if(revision && revision.version !== (project.contractVersion || 0)) throw new AppError('The contract changed. Reload before resending.',409,'CONTRACT_VERSION_CONFLICT');
    if (project.talentRequestId) {
      const request = await TalentRequest.findById(project.talentRequestId);
      if (request?.clientSelectionSubmittedAt) {
        const acceptedIds = request.clientDecisions.filter(decision => decision.decision === 'accepted').map(decision => decision.workerId.toString());
        if (!acceptedIds.length || project.teamMembers.some(member => !acceptedIds.includes(member.workerId.toString()))) {
          throw new AppError('The client selection changed. Update the project team to accepted candidates before sending the contract.', 409, 'CLIENT_SELECTION_CHANGED');
        }
      } else if (request?.shortlistedWorkerIds?.length && !request.workerId) {
        throw new AppError('Wait for the client to submit their candidate decisions before sending this contract.', 409, 'CLIENT_SELECTION_REQUIRED');
      }
    }

    const company = await Company.findById(project.companyId);
    if (!company) throw Errors.NotFound('Client company');

    // Older sign-up records may have a company owner but no CompanyAuth.companyId.
    // Resolve that legacy link before sending the contract and repair it once found.
    let account = await CompanyAuth.findOne({ companyId: project.companyId }).sort({ createdAt: 1 });
    if (!account && company.ownerId) {
      account = await CompanyAuth.findById(company.ownerId);
    }
    if (!account && project.talentRequestId) {
      const request = await TalentRequest.findById(project.talentRequestId).select('email');
      if (request?.email) {
        account = await CompanyAuth.findOne({ email: request.email.trim().toLowerCase() });
      }
    }
    if (!account) throw new AppError('Client company account is not available. Ask the client to complete signup with the request email before sending the contract.', 400, 'COMPANY_ACCOUNT_REQUIRED');
    if (!account.companyId || account.companyId.toString() !== company._id.toString()) {
      account.companyId = company._id;
      await account.save();
    }

    // Archive the exact previous terms and acceptance before publishing a new version.
    project.$where = {__v: project.__v};
    if(project.contractSentAt && !project.contractVersions?.length) {
      project.contractVersions = [{version:project.contractVersion||0,title:project.title,description:project.description,scope:project.scope,budget:project.budget,currency:project.currency,paymentTerms:project.paymentTerms,clientTerms:project.clientTerms,deliverables:[...project.deliverables],teamMembers:project.teamMembers.map(m=>({workerId:m.workerId,role:m.role})),startDate:project.startDate,targetEndDate:project.targetEndDate,sentAt:project.contractSentAt,acceptedAt:project.clientAcceptedAt,acceptedBy:project.clientAcceptedBy}];
    }
    if(revision) { const {version,...terms}=revision; Object.assign(project,terms); }
    if (project.startDate && project.targetEndDate && project.targetEndDate < project.startDate) throw new AppError('End date must be on or after start date.', 422, 'INVALID_PROJECT_DATES');
    const isRevision=Boolean(project.contractSentAt);
    if (isRevision && project.contractorAcceptances?.length) throw new AppError('A talent has signed this project. Create a new agreement for changes.', 409, 'TALENT_CONTRACT_ACCEPTED');
    project.contractVersion = (project.contractVersion || 0) + 1;
    if(!project.contractActivity)project.contractActivity=[];
    const activityAt=new Date();
    if(isRevision)project.contractActivity.push({event:'revised',version:project.contractVersion,at:activityAt,by:req.user!.email});
    project.contractActivity.push({event:'sent',version:project.contractVersion,at:activityAt,by:req.user!.email});
    project.status = 'contract_sent';
    project.contractSentAt = new Date();
    project.clientAcceptedAt = null;
    project.clientAcceptedBy = null;
    project.clientSignature = undefined;
    project.contractVersions.push({version:project.contractVersion,title:project.title,description:project.description,scope:project.scope,budget:project.budget,currency:project.currency,paymentTerms:project.paymentTerms,clientTerms:project.clientTerms,deliverables:[...project.deliverables],teamMembers:project.teamMembers.map(m=>({workerId:m.workerId,role:m.role})),startDate:project.startDate,targetEndDate:project.targetEndDate,sentAt:project.contractSentAt,sentBy:req.user!.email,acceptedAt:null,acceptedBy:null});
    project.markModified('contractVersions');
    project.increment();
    await project.save();

    const actionUrl = `/dashboard?tab=contracts#project-contract-${project._id.toString()}`;
    await CompanyNotification.create({
      companyId: project.companyId,
      projectId: project._id,
      type: 'project_contract',
      title: 'Project contract ready for review',
      message: `The Dechub-Bridge project contract for ${project.title} is ready for your acceptance.`,
      actionUrl,
    });
    void sendEmail(account.email, `Review project contract: ${project.title}`, `<p>Hi ${account.firstName},</p><p>Your Dechub-Bridge project contract is ready for review and acceptance.</p><p><strong>Project:</strong> ${project.title}</p><p><strong>Budget:</strong> ${project.currency} ${project.budget.toLocaleString()}</p>${dashboardEmailLink(actionUrl, 'Review project contract')}`).catch(emailError => logger.error(`Project contract email failed for ${project._id.toString()}`, emailError));
    ok(res, { ...serializeProject(project), emailQueued: true });
  } catch (error) {
    if (error instanceof AppError || error instanceof z.ZodError) {
      next(error);
      return;
    }
    next(new AppError(
      `Project contract could not be sent: ${error instanceof Error ? error.message : 'Unknown database error'}`,
      500,
      'PROJECT_SEND_FAILED',
    ));
  }
}

export async function acceptProjectContract(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const account = await CompanyAuth.findById(req.user!.sub).select('firstName lastName email');
    if (!account) throw Errors.NotFound('Company account');
    const project = await Project.findOne({ _id: req.params.id, companyId: company._id });
    if (!project) throw Errors.NotFound('Project');
    if (project.status !== 'contract_sent') throw new AppError('This project contract is not awaiting acceptance.', 400, 'INVALID_PROJECT_STATUS');

    if (project.talentRequestId && (!project.startDate || !project.targetEndDate)) {
      const request = await TalentRequest.findOne({ _id: project.talentRequestId, companyId: company._id });
      project.startDate = project.startDate ?? request?.expectedStartDate ?? null;
      project.targetEndDate = project.targetEndDate ?? request?.expectedEndDate ?? null;
    }

    const viewedVersion = z.object({version:z.number().int().min(0).default(0)}).parse(req.body||{}).version;
    if(viewedVersion !== (project.contractVersion||0)) throw new AppError('This contract has been revised. Refresh and review the latest version before accepting.',409,'CONTRACT_VERSION_CONFLICT');
    const signature = readContractSignature(req.body?.signature, Boolean(project.clientTerms), 1, account.email, String(viewedVersion));
    if (signature) project.clientSignature = signature;
    project.$where = {__v:project.__v,status:'contract_sent'};
    project.increment();
    project.status = 'active';
    project.clientAcceptedAt = new Date();
    project.clientAcceptedBy = account.email;
    if(!project.contractActivity)project.contractActivity=[];
    project.contractActivity.push({event:'accepted',version:project.contractVersion||0,at:project.clientAcceptedAt,by:account.email});
    const signedVersion=project.contractVersions?.find(v=>v.version===project.contractVersion);
    if(signedVersion){signedVersion.acceptedAt=project.clientAcceptedAt;signedVersion.acceptedBy=account.email;project.markModified('contractVersions');}
    await project.save();
    if (project.talentRequestId) await TalentRequest.updateOne({ _id: project.talentRequestId, companyId: company._id }, { $set: { unread: true } });


    if(!project.manualTalentContracts) void notifyWorkers(project, 'Review your project contract', `The client has approved ${project.title}. Open Contracts in your contractor dashboard to review and accept.`, `/talent/dashboard?tab=contract&project=${project._id}`).catch(error => logger.error('Worker project contract email failed', error));
    void sendAdminEmail(`Client accepted project: ${project.title}`, `${company.companyName ?? 'Client company'} accepted the project contract for ${project.title}.`, project.talentRequestId).catch(error => logger.error('Client contract acceptance email failed', error));
    await CompanyNotification.create({
      companyId: company._id,
      projectId: project._id,
      type: 'project_active',
      title: 'Project is active',
      message: `${project.title} is active. You can now create tasks for the delivery team.`,
      actionUrl: projectActionUrl(project._id.toString()),
    });

    ok(res, serializeProject(project));
  } catch (error) { if(error instanceof Error && ['DocumentNotFoundError','VersionError'].includes(error.name)){next(new AppError('The contract changed. Refresh before accepting.',409,'CONTRACT_VERSION_CONFLICT'));return;} next(error); }
}

export async function recordClientContractActivity(req:Request,res:Response,next:NextFunction){
  try{
    const input=z.object({event:z.enum(['viewed','changes_requested']),version:z.number().int().min(0),note:z.string().trim().max(2000).optional()}).parse(req.body);
    if(input.event==='changes_requested'&&!input.note)throw new AppError('Enter the changes you need.',422,'CHANGE_REASON_REQUIRED');
    const company=await getCompanyForUser(req.user!.sub);
    const account=await CompanyAuth.findById(req.user!.sub).select('email');
    if(!account)throw Errors.NotFound('Company account');
    const project=await Project.findOne({_id:req.params.id,companyId:company._id});
    if(!project||!project.contractSentAt)throw Errors.NotFound('Sent contract');
    if((project.contractVersion||0)!==input.version)throw new AppError('This contract was revised. Refresh to review the latest version.',409,'CONTRACT_VERSION_CONFLICT');
    if(input.event==='changes_requested'&&project.status!=='contract_sent')throw new AppError('Changes can only be requested for a contract awaiting acceptance.',409,'INVALID_PROJECT_STATUS');
    const filter:any={_id:project._id,companyId:company._id,__v:project.__v};
    if(input.event==='viewed')filter.contractActivity={$not:{$elemMatch:{event:'viewed',version:input.version,by:account.email}}};
    const result=await Project.updateOne(filter,{$push:{contractActivity:{event:input.event,version:input.version,at:new Date(),by:account.email,note:input.note||''}},$inc:{__v:1}});
    if(result.modifiedCount&&input.event==='changes_requested'){
      if(project.talentRequestId)await TalentRequest.updateOne({_id:project.talentRequestId,companyId:company._id},{$set:{unread:true}});
      void sendAdminEmail('Contract changes requested: '+project.title,'The client requested changes to contract version '+input.version+'.\nRequested changes: ' + input.note, project.talentRequestId).catch(error=>logger.error('Contract change email failed',error));
    }
    if(!result.modifiedCount&&input.event==='changes_requested')throw new AppError('The contract changed. Refresh and try again.',409,'CONTRACT_VERSION_CONFLICT');
    const latest=await Project.findOne({_id:project._id,companyId:company._id});
    ok(res,{activity:latest?.contractActivity||[]});
  }catch(error){next(error);}
}

export async function listCompanyProjects(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const projects = await Project.find({ companyId: company._id }).sort({ createdAt: -1 });
    const demoRequests = await TalentRequest.find({
      companyId: company._id,
      $or: [{ source: 'Bridge book a demo' }, { projectType: 'Bridge demo' }],
    }).sort({ createdAt: -1 }).lean();
    const requestIds = demoRequests.map((request) => request._id);
    const demoBookings = await DemoBooking.find({ talentRequestId: { $in: requestIds } }).sort({ startAt: -1 }).lean();
    const bookingByRequestId = new Map(demoBookings.map((booking) => [String(booking.talentRequestId), booking]));
    const demoProjects = demoRequests.map((request) => {
      const booking = bookingByRequestId.get(String(request._id));
      return {
      _id: request._id,
      companyId: company._id,
      talentRequestId: request._id,
      title: request.projectName || 'Bridge demo request',
      description: request.projectDescription || 'A Bridge product walkthrough request.',
      scope: request.requestedServices?.length ? request.requestedServices.join(', ') : 'Bridge product walkthrough',
      budget: 0,
      currency: 'USD',
      paymentTerms: '',
      startDate: booking?.startAt ?? request.createdAt,
      targetEndDate: booking?.startAt ?? request.createdAt,
      deliverables: ['Demo meeting', 'Product walkthrough'],
      teamMembers: [],
      teamAccess: [],
      status: booking?.status === 'cancelled' ? 'cancelled' : 'draft',
      contractActivity: [],
      contractVersion: 0,
      contractVersions: [],
      contractSentAt: null,
      clientAcceptedAt: null,
      clientAcceptedBy: null,
      contractorAcceptances: [],
      paymentMode: null,
      paymentReference: null,
      paymentProofUrl: null,
      paymentSubmittedAt: null,
      paymentVerifiedAt: null,
      completedAt: null,
      deliveryCompletedAt: null,
      createdByAdminEmail: 'prasanna@dechub.in',
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      demoMetadata: {
        startAt: booking?.startAt ?? request.createdAt,
        status: booking?.status ?? 'requested',
        hostName: 'Prasanna',
        hostEmail: 'prasanna@dechub.in',
      },
    };});
    const serializedProjects = await serializeCompanyProjects(projects);
    ok(res, [...demoProjects, ...serializedProjects]);
  } catch (error) { next(error); }
}

export async function createProjectTask(req:Request,res:Response,next:NextFunction){return createAssignedTask(req,res,next,false);}
export async function createAdminProjectTask(req:Request,res:Response,next:NextFunction){return createAssignedTask(req,res,next,true);}
async function createAssignedTask(req: Request, res: Response, next: NextFunction,admin:boolean): Promise<void> {
  let attachment: Awaited<ReturnType<typeof uploadTaskAttachmentFile>> | undefined;
  let savedTask: InstanceType<typeof ProjectTask> | undefined;
  let committed=false;
  try {
    let payload=req.body;
    if(req.body.payload){try{payload=JSON.parse(req.body.payload);}catch{throw new AppError('Invalid task details.',422,'INVALID_TASK');}}
    const data=taskSchema.parse(payload);
    const company = admin?null:await getCompanyForUser(req.user!.sub);
    const project = await Project.findOne({ _id: req.params.id, ...(company?{companyId:company._id}:{}), status: { $in: ['active', 'payment_submitted'] } });
    if (!project) throw new AppError('Only active projects can receive tasks.', 400, 'PROJECT_NOT_ACTIVE');

    if(admin?project.deliveryMode!=='bridge_managed':project.deliveryMode==='bridge_managed')throw new AppError(admin?'Task assignment is managed by the client for this project.':'Bridge assigns tasks for this project.',403,'TASK_ASSIGNMENT_FORBIDDEN');
    const permittedWorkerIds = new Set(project.teamMembers.map((member) => member.workerId.toString()));
    if (data.assigneeWorkerIds.some((workerId) => !permittedWorkerIds.has(workerId))) throw Errors.Forbidden();

    const task = new ProjectTask({
      ...data,
      projectId: project._id,
      companyId: project.companyId,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      createdByCompanyUserId:admin?null:req.user!.sub,
      createdByAdminEmail:admin?req.user!.email:null,
    });

    if(req.file){attachment=await uploadTaskAttachmentFile(req.file,String(project.companyId),'tasks/'+task._id);task.attachmentName=attachment.fileName;task.assignmentAttachment=attachment;}
    await task.save();savedTask=task;
    committed=true;
    await Project.updateOne({_id:project._id},{$pull:{deliveryCompletions:{workerId:{$in:data.assigneeWorkerIds}}},$set:{deliveryCompletedAt:null}});
    const taskView = task.toObject(); delete taskView.assignmentAttachment;
    created(res, taskView);

    // Delivery notifications must not delay or fail an already saved task.
    void (async () => {
      const workers = await Worker.find({ _id: { $in: data.assigneeWorkerIds } }).select('email firstName');
      await ContractorNotification.insertMany(data.assigneeWorkerIds.map((workerId) => ({
        workerId,
        type: 'general',
        title: 'New project task assigned',
        message: `You have been assigned "${task.title}" in ${project.title}.`,
        actionUrl: `/talent/dashboard?tab=projects&project=${project._id}&task=${task._id}`,
      })));
      await Promise.all(workers.map((worker) => sendEmail(worker.email, `New task: ${task.title}`, `<p>Hi ${worker.firstName},</p><p>You have a new task in ${project.title}: <strong>${task.title}</strong>.</p>` + dashboardEmailLink('/talent/dashboard?tab=projects&project=' + project._id + '&task=' + task._id, 'Open assigned task'))));

    })().catch((error) => logger.error('Project task notification failed', { taskId: task._id.toString(), error }));

  } catch(error){if(!committed){if(attachment)await removeTaskAttachmentFile(attachment).catch(()=>{});if(savedTask)await ProjectTask.deleteOne({_id:savedTask._id}).catch(()=>{});}next(error);}
}

export async function listCompanyProjectTasks(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const project = await Project.findOne({ _id: req.params.id, companyId: company._id });
    if (!project) throw Errors.NotFound('Project');
    const tasks = await ProjectTask.find({ projectId: project._id }).sort({ createdAt: -1 });
    ok(res, tasks.map((task) => task.toObject()));
  } catch (error) { next(error); }
}

export async function submitProjectPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({ paymentReference: z.string().trim().min(3).max(240), paymentProofUrl: z.string().trim().url().max(1000).optional() }).parse(req.body);
    const company = await getCompanyForUser(req.user!.sub);
    const project = await Project.findOne({ _id: req.params.id, companyId: company._id });
    if (!project) throw Errors.NotFound('Project');
    if (project.status !== 'active') throw new AppError('Payment can be submitted only for an active project.', 400, 'INVALID_PROJECT_STATUS');

    project.status = 'payment_submitted';
    project.paymentReference = data.paymentReference;
    project.paymentProofUrl = data.paymentProofUrl ?? null;
    project.paymentSubmittedAt = new Date();
    await project.save();
    await sendAdminEmail(`Payment submitted: ${project.title}`, `Client payment reference ${data.paymentReference} was submitted for ${project.title}. Verify it in the admin dashboard.`, project.talentRequestId);
    ok(res, serializeProject(project));
  } catch (error) { next(error); }
}

export async function verifyProjectPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const project = await Project.findById(req.params.id);
    if (!project) throw Errors.NotFound('Project');
    if (project.status !== 'payment_submitted') throw new AppError('No payment submission is awaiting verification.', 400, 'INVALID_PROJECT_STATUS');

    project.status = 'active';
    project.paymentVerifiedAt = new Date();
    project.paymentVerifiedBy = req.user!.email;
    await project.save();

    await CompanyNotification.create({ companyId: project.companyId, projectId: project._id, type: 'project_completed', title: 'Payment confirmed', message: `Payment has been verified for ${project.title}.`, actionUrl: projectActionUrl(project._id.toString()) });
    await notifyWorkers(project, 'Payment confirmed', `Payment has been verified for ${project.title}.`);
    await sendAdminEmail(`Payment confirmed: ${project.title}`, `Payment was verified for ${project.title}.`, project.talentRequestId);
    ok(res, serializeProject(project));
  } catch (error) { next(error); }
}

async function serializeWorkerProject(project: InstanceType<typeof Project>, workerId: string) {
  const company = await Company.findById(project.companyId).select('companyName companyWebsite companyCountry addressLine1 addressCity');
  const team = await Worker.find({ _id: { $in: project.teamMembers.map(member => member.workerId) } }).select('firstName lastName email phone country kycStatus');
  const signer = team.find(worker => String(worker._id) === workerId);
  const talentContract = project.teamMembers.find(member => String(member.workerId) === workerId)?.talentContract;
  const agreedAmount = project.teamMembers.find(member => String(member.workerId) === workerId)?.agreedAmount ?? null;
  const acceptance = project.contractorAcceptances?.find(entry => entry.workerId.toString() === workerId);
  return {
    _id: project._id, title: project.title, description: project.description, scope: talentContract?.scope ?? project.scope,
    deliverables: talentContract?.deliverables ?? project.deliverables, budget: agreedAmount ?? 0, agreedAmount, currency: project.currency,
    paymentTerms: talentContract?.paymentTerms ?? project.paymentTerms, startDate: project.startDate, targetEndDate: project.targetEndDate,
    status: project.status, createdAt: project.createdAt, teamMembers: project.teamMembers.map(member => ({ workerId: member.workerId, role: member.role })),
    talentContractTerms: talentContract?.terms,
    talentContractVersion: talentContract?.sentAt ? new Date(talentContract.sentAt).toISOString() : String(project.contractVersion || 0),
    talentIdentity: signer ? { name: [signer.firstName, signer.lastName].filter(Boolean).join(' '), email: signer.email, phone: signer.phone, country: signer.country, kycStatus: signer.kycStatus } : undefined,
    talentContractAvailable: !project.manualTalentContracts||!!talentContract,
    clientAcceptedAt: project.clientAcceptedAt, contractorAcceptedAt: acceptance?.acceptedAt ?? null,
    deliveryCompletedAt: project.deliveryCompletedAt,
    contractorCompletedAt: project.deliveryCompletions?.find(entry => entry.workerId.toString() === workerId)?.completedAt ?? null,
    teamDirectory: project.teamMembers.map(member => {
      const worker = team.find(worker => String(worker._id) === String(member.workerId));
      return { workerId: String(member.workerId), name: worker ? worker.firstName + ' ' + worker.lastName : 'Team member', role: member.role, isSelf: String(member.workerId) === workerId,
        status: project.deliveryCompletions.some(entry => String(entry.workerId) === String(member.workerId)) ? 'Completed' : project.contractorAcceptances.some(entry => String(entry.workerId) === String(member.workerId)) ? 'In progress' : 'Awaiting acceptance' };
    }),
    assignedRole: project.teamMembers.find(member => member.workerId.toString() === workerId)?.role ?? '',
    companyDetails: company ? { name: company.companyName, website: company.companyWebsite, country: company.companyCountry, address: [company.addressLine1, company.addressCity].filter(Boolean).join(', ') } : null,
  };
}

export async function listWorkerProjects(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const worker = await getWorkerFromRequest(req);
    const projects = await Project.find({ 'teamMembers.workerId': worker._id, clientAcceptedAt: { $ne: null }, status: { $in: ['active', 'payment_submitted', 'completed'] } }).sort({ updatedAt: -1 });
    ok(res, await Promise.all(projects.map(project => serializeWorkerProject(project, worker._id.toString()))));
  } catch (error) { next(error); }
}

export async function acceptWorkerProjectContract(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const worker = await getWorkerFromRequest(req);
    const project = await Project.findOne({ _id: req.params.id, 'teamMembers.workerId': worker._id, clientAcceptedAt: { $ne: null }, status: { $in: ['active', 'payment_submitted'] } });
    if (!project) throw new AppError('This project contract is not available for your acceptance. The client must approve it first.', 409, 'CONTRACT_NOT_AVAILABLE');
    if(project.manualTalentContracts&&!project.teamMembers.find(m=>String(m.workerId)===String(worker._id))?.talentContract)throw new AppError('Admin has not sent your individual talent contract yet.',409,'TALENT_CONTRACT_NOT_SENT');
    const talentTerms = project.teamMembers.find(member => String(member.workerId) === String(worker._id))?.talentContract;
    const version = talentTerms?.sentAt ? new Date(talentTerms.sentAt).toISOString() : String(project.contractVersion || 0);
    if ((req.body?.signature || talentTerms?.terms) && req.body?.version !== version) throw new AppError('The contract changed. Reload it before signing.', 409, 'CONTRACT_VERSION_CONFLICT');
    const signature = readContractSignature(req.body?.signature, Boolean(talentTerms?.terms), 4, worker.email, version);
    const updated = await Project.findOneAndUpdate({
      _id: project._id, ...(talentTerms?.sentAt ? { teamMembers: { $elemMatch: { workerId: worker._id, 'talentContract.sentAt': talentTerms.sentAt } } } : { 'teamMembers.workerId': worker._id, ...(signature ? { contractVersion: project.contractVersion ?? { $exists: false } } : {}) }), clientAcceptedAt: { $ne: null }, status: { $in: ['active', 'payment_submitted'] },
      'contractorAcceptances.workerId': { $ne: worker._id },
    }, { $push: { contractorAcceptances: { workerId: worker._id, email: worker.email, acceptedAt: new Date() }, ...(signature ? { talentSignatures: { workerId: worker._id, signature } } : {}) }, $inc: { __v: 1 } }, { new: true, runValidators: true });
    if (!updated && !project.contractorAcceptances?.some(entry => String(entry.workerId) === String(worker._id))) throw new AppError('The contract changed. Reload it before signing.', 409, 'CONTRACT_VERSION_CONFLICT');
    const result = updated ?? project;
    if (!result) throw Errors.NotFound('Project');
    if (updated) {
      if (project.talentRequestId) await TalentRequest.updateOne({ _id: project.talentRequestId, companyId: project.companyId }, { $set: { unread: true } });
      void sendAdminEmail('Contract approved by contractor: ' + project.title, worker.firstName + ' ' + worker.lastName + ' (' + worker.email + ') accepted the project contract for ' + project.title + '.', project.talentRequestId).catch(error => logger.error('Contractor acceptance email failed', error));
      void CompanyNotification.create({ companyId: project.companyId, projectId: project._id, type: 'general', title: 'Contract approved by contractor', message: worker.firstName + ' ' + worker.lastName + ' accepted the contract for ' + project.title + '.', actionUrl: '/dashboard?tab=contracts#project-contract-' + project._id }).catch(error => logger.error('Contractor acceptance notification failed', error));
    }
    ok(res, await serializeWorkerProject(result, worker._id.toString()));
  } catch (error) { next(error); }
}

export async function listWorkerProjectTasks(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const worker = await getWorkerFromRequest(req);
    const project = await Project.findOne({ _id: req.params.id, 'teamMembers.workerId': worker._id, clientAcceptedAt: { $ne: null }, status: { $in: ['active', 'payment_submitted', 'completed'] } });
    if (!project) throw Errors.NotFound('Project');
    const tasks = await ProjectTask.find({ projectId: project._id, assigneeWorkerIds: worker._id }).sort({ dueDate: 1, createdAt: -1 });
    ok(res, tasks.map((task) => task.toObject()));
  } catch (error) { next(error); }
}

export async function recordWorkerDeliveryCompletion(project: InstanceType<typeof Project>, workerId: string) {
  const updated = await Project.findOneAndUpdate({ _id: project._id, 'teamMembers.workerId': workerId, 'deliveryCompletions.workerId': { $ne: workerId } }, { $push: { deliveryCompletions: { workerId, completedAt: new Date() } } }, { new: true });
  const current = updated ?? await Project.findById(project._id);
  if (!current) throw Errors.NotFound('Project');
  const teamIds = [...new Set(current.teamMembers.map(member => member.workerId.toString()))];
  if (teamIds.length && teamIds.every(id => current.deliveryCompletions.some(entry => entry.workerId.toString() === id))) {
    await Project.updateOne({ _id: current._id, deliveryCompletedAt: null, 'deliveryCompletions.workerId': { $all: teamIds } }, { $set: { deliveryCompletedAt: new Date() } });
  }
  if (updated && current.talentRequestId) await TalentRequest.updateOne({ _id: current.talentRequestId, companyId: current.companyId }, { $set: { unread: true } });
  if (updated) void CompanyNotification.create({ companyId: current.companyId, projectId: current._id, type: 'general', title: 'Contractor delivery completed', message: 'An assigned contractor completed delivery for ' + current.title + '.', actionUrl: projectActionUrl(current._id.toString()) }).catch(error => logger.error('Delivery completion notification failed', error));
  return await Project.findById(current._id);
}

export async function completeWorkerProject(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const worker = await getWorkerFromRequest(req);
    const project = await Project.findOne({ _id: req.params.id, 'teamMembers.workerId': worker._id, clientAcceptedAt: { $ne: null }, 'contractorAcceptances.workerId': worker._id, status: { $in: ['active', 'payment_submitted', 'completed'] } });
    if (!project) throw new AppError('Accept this assigned project contract before completing delivery.', 403, 'PROJECT_CONTRACT_REQUIRED');
    const remaining = await ProjectTask.countDocuments({ projectId: project._id, assigneeWorkerIds: worker._id, status: { $ne: 'completed' } });
    if (remaining) throw new AppError('Complete all your assigned tasks before marking this project completed.', 409, 'TASKS_INCOMPLETE');
    const completed = await recordWorkerDeliveryCompletion(project, worker._id.toString());
    if (!completed) throw Errors.NotFound('Project');
    ok(res, await serializeWorkerProject(completed, worker._id.toString()));
  } catch (error) { next(error); }
}

export async function updateWorkerProjectTask(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({ status: z.enum(['todo', 'in_progress', 'completed']), completionNote: z.string().trim().max(3000).optional() }).parse(req.body);
    const worker = await getWorkerFromRequest(req);
    const task = await ProjectTask.findOne({ _id: req.params.taskId, assigneeWorkerIds: worker._id });
    if (!task) throw Errors.NotFound('Assigned task');
    const project = await Project.findOne({ _id: task.projectId, 'teamMembers.workerId': worker._id });
    if (!project || !project.clientAcceptedAt || !project.contractorAcceptances?.some(entry => entry.workerId.toString() === worker._id.toString())) throw new AppError('Accept the project contract in Contracts before updating tasks.', 403, 'PROJECT_CONTRACT_REQUIRED');
    if (!['active', 'payment_submitted'].includes(project.status)) throw new AppError('This task cannot be updated.', 400, 'TASK_NOT_ACTIVE');

    if(project.deliveryMode==='bridge_managed')throw new AppError('Submit through Work Updates for admin review.',403,'ADMIN_REVIEW_REQUIRED');
    if (project.deliveryCompletions?.some(entry => entry.workerId.toString() === worker._id.toString())) throw new AppError('This delivery has been completed and is ready for invoicing.', 409, 'DELIVERY_COMPLETED');
    task.status = data.status;
    task.completionNote = data.completionNote ?? task.completionNote;
    task.completedAt = data.status === 'completed' ? new Date() : null;
    await task.save();

    if (data.status === 'completed') {
      const remaining = await ProjectTask.countDocuments({ projectId: project._id, assigneeWorkerIds: worker._id, status: { $ne: 'completed' } });
      if (remaining === 0) await recordWorkerDeliveryCompletion(project, worker._id.toString());
      await CompanyNotification.create({ companyId: project.companyId, projectId: project._id, type: 'task_completed', title: 'Task completed', message: `${worker.firstName} completed "${task.title}" in ${project.title}.`, actionUrl: projectActionUrl(project._id.toString()) });
    }
    ok(res, task.toObject());
  } catch (error) { next(error); }
}

export async function listCompanyNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const notifications = await CompanyNotification.find({ companyId: company._id }).sort({ createdAt: -1 }).limit(50);
    ok(res, notifications.map(notification => notification.toObject()));
  } catch (error) { next(error); }
}

export async function markCompanyNotificationRead(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const notification = await CompanyNotification.findOneAndUpdate({ _id: req.params.id, companyId: company._id }, { readAt: new Date() }, { new: true });
    if (!notification) throw Errors.NotFound('Notification');
    ok(res, notification.toObject());
  } catch (error) { next(error); }
}

export async function updateProjectPaymentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { done } = z.object({ done: z.boolean() }).parse(req.body);
    const project = await Project.findById(req.params.id);
    if (!project) throw Errors.NotFound('Project');
    if (!project.deliveryCompletedAt) throw new AppError('Complete project delivery before updating payment status.', 409, 'DELIVERY_NOT_COMPLETED');
    if (!['active', 'payment_submitted', 'completed'].includes(project.status)) throw new AppError('Payment status cannot be changed for this project.', 409, 'INVALID_PROJECT_STATUS');
    const alreadyDone = Boolean(project.paymentVerifiedAt);
    const updated = await Project.findOneAndUpdate({ _id: project._id, deliveryCompletedAt: { $ne: null }, status: { $in: ['active', 'payment_submitted', 'completed'] } }, { $set: {
      status: project.status === 'completed' ? 'completed' : done ? 'active' : project.paymentSubmittedAt ? 'payment_submitted' : 'active',
      paymentVerifiedAt: done ? project.paymentVerifiedAt ?? new Date() : null,
      paymentVerifiedBy: done ? req.user!.email : null,
    } }, { new: true, runValidators: true });
    if (!updated) throw new AppError('Project status changed. Refresh and try again.', 409, 'PROJECT_CHANGED');
    if (updated.talentRequestId) await TalentRequest.updateOne({ _id: updated.talentRequestId, companyId: updated.companyId }, { $set: { unread: true } });
    if (alreadyDone !== done) {
      void CompanyNotification.create({ companyId: updated.companyId, projectId: updated._id, type: 'general', title: done ? 'Payment confirmed' : 'Project payment pending', message: done ? 'Admin confirmed payment for ' + updated.title + '.' : 'Admin marked payment as not done for ' + updated.title + '.', actionUrl: projectActionUrl(updated._id.toString()) }).catch(error => logger.error('Payment status notification failed', error));
    }
    ok(res, serializeProject(updated));
  } catch (error) { next(error); }
}

export async function closeCompanyProject(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const company = await getCompanyForUser(req.user!.sub);
    const project = await Project.findOne({ _id: req.params.id, companyId: company._id });
    if (!project) throw Errors.NotFound('Project');
    if (project.status === 'completed') { ok(res, serializeProject(project)); return; }
    if (!['active','payment_submitted'].includes(project.status)) throw new AppError('Only an active project can be closed.',409,'INVALID_PROJECT_STATUS');
    if (!await ProjectTask.exists({projectId:project._id}) || await ProjectTask.exists({projectId:project._id,status:{$ne:'completed'}})) throw new AppError('Approve all project tasks before closing the project.',409,'TASKS_NOT_COMPLETED');
    const updated = await Project.findOneAndUpdate({_id:project._id,companyId:company._id,status:project.status},{$set:{status:'completed',completedAt:new Date()}},{new:true,runValidators:true});
    if (!updated) throw new AppError('Project changed. Refresh and try again.',409,'PROJECT_CHANGED');
    void sendProjectEquipmentCompletionEmail(updated,company).catch(error=>logger.error('Project completion equipment email failed',error));
    await notifyWorkers(updated,'Project completed',updated.title + ' has been closed and completed by the client.');
    ok(res,serializeProject(updated));
  } catch(error) { next(error); }
}
