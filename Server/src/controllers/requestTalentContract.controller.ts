import { readContractSignature, talentTermsSchema } from '../utils/contractSigning';
import { dashboardEmailLink, queueAdminDashboardEmail } from '../utils/email';
import {Request,Response,NextFunction} from 'express';
import {z} from 'zod';
import {TalentRequest} from '../models/TalentRequest';
import {Worker} from '../models/Worker';
import {TalentRequestContract} from '../models/TalentRequestContract';
import {ContractorNotification} from '../models/ContractorNotification';
import {Errors,AppError,ok} from '../utils/response';
import {queueEmail} from '../services/emailQueue.service';
import {escapeMessageHtml as esc} from '../services/messageAlerts.service';
import {logger} from '../utils/logger';
const id=z.string().regex(/^[a-f\d]{24}$/i);
const input=z.object({terms:talentTermsSchema.optional(),scope:z.string().trim().min(3).max(10000),paymentTerms:z.string().trim().max(1200).optional(),deliverables:z.array(z.string().trim().min(1).max(600)).max(50).optional(),agreedAmount:z.number().finite().positive(),currency:z.enum(['USD','INR','AED']),version:z.number().int().nonnegative()});
async function context(req:Request){const request=await TalentRequest.findById(id.parse(req.params.requestId));if(!request)throw Errors.NotFound('Request');const workerId=id.parse(req.params.workerId);const ids=[request.workerId,...(request.shortlistedWorkerIds||[]),...(request.clientDecisions||[]).filter(d=>d.decision==='accepted').map(d=>d.workerId)].filter(Boolean).map(String);if(!ids.includes(workerId))throw Errors.NotFound('Request talent');const worker=await Worker.findById(workerId).select('firstName lastName roleTitle email status phone country kycStatus');if(!worker)throw Errors.NotFound('Talent');const contract=await TalentRequestContract.findOne({requestId:request._id,workerId});return{request,worker,contract};}
export async function getRequestTalentContract(req:Request,res:Response,next:NextFunction){try{const {request,worker,contract}=await context(req);ok(res,{projectTitle:contract?.projectTitle||request.projectName||request.projectType,talentName:[worker.firstName,worker.lastName].join(' '),role:worker.roleTitle,email:worker.email,phone:worker.phone,country:worker.country,kycStatus:worker.kycStatus,contractId:contract?._id??request._id,terms:contract?.terms??{companyName:request.companyName,jobRole:worker.roleTitle,startDate:request.expectedStartDate?.toISOString().slice(0,10),endDate:request.expectedEndDate?.toISOString().slice(0,10)},currency:contract?.currency||'USD',agreedAmount:contract?.agreedAmount||0,scope:contract?.scope||request.projectDescription,paymentTerms:contract?.paymentTerms||'',deliverables:contract?.deliverables||[],version:contract?.revision||0,accepted:!!contract?.acceptedAt,canSend:worker.status!=='terminated'});}catch(e){next(e);}}
export async function sendRequestTalentContract(req:Request,res:Response,next:NextFunction){try{const data=input.parse(req.body),{request,worker,contract}=await context(req);if(worker.status==='terminated')throw Errors.Forbidden();if(contract?.acceptedAt)throw new AppError('Accepted contract terms cannot be replaced.',409,'CONTRACT_ACCEPTED');if((contract?.revision||0)!==data.version)throw new AppError('Contract changed. Reopen the form.',409,'CONTRACT_CHANGED');let saved;
 const values={projectTitle:request.projectName||request.projectType,scope:data.scope,terms:data.terms??contract?.terms,paymentTerms:data.paymentTerms??contract?.paymentTerms??'',deliverables:data.deliverables??contract?.deliverables??[],agreedAmount:data.agreedAmount,currency:data.currency,sentAt:new Date()};
 if(contract)saved=await TalentRequestContract.findOneAndUpdate({_id:contract._id,revision:data.version,acceptedAt:null},{$set:values,$inc:{revision:1}},{new:true,runValidators:true});else try{saved=await TalentRequestContract.create({...values,requestId:request._id,workerId:worker._id});}catch(e){if((e as any).code===11000)throw new AppError('Contract changed. Reopen the form.',409,'CONTRACT_CHANGED');throw e;}
 if(!saved)throw new AppError('Contract changed. Reopen the form.',409,'CONTRACT_CHANGED');
 const actionUrl = '/talent/dashboard?tab=contract&requestContract=' + saved._id;
 await ContractorNotification.create({workerId:worker._id,type:'contract_pending',title:'New talent contract',message:'Review your contract for '+values.projectTitle,actionUrl});
 void queueEmail(worker.email,'Bridge contract: '+values.projectTitle,'<h2>Your contract is ready</h2><p>Hi '+esc(worker.firstName)+',</p><p>Admin sent you a contract for '+esc(values.projectTitle)+'. Open Contracts in your Bridge dashboard to review and accept.</p>'+dashboardEmailLink(actionUrl, 'Review talent contract')).catch(e=>logger.error('Request talent contract email queue failed',e));ok(res,{sent:true});
}catch(e){next(e);}}
export async function listRequestTalentContracts(req:Request,res:Response,next:NextFunction){try{if(!req.worker)throw Errors.Unauthorized();const [rows, worker] = await Promise.all([
    TalentRequestContract.find({workerId:req.worker.sub}).sort({sentAt:-1}).lean(),
    Worker.findById(req.worker.sub).select('firstName lastName email phone country kycStatus'),
  ]);
  ok(res,rows.map(row => ({...row, talentIdentity: worker ? {
    name: [worker.firstName, worker.lastName].filter(Boolean).join(' '), email: worker.email,
    phone: worker.phone, country: worker.country, kycStatus: worker.kycStatus,
  } : undefined})));}catch(e){next(e);}}
export async function acceptRequestTalentContract(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.worker) throw Errors.Unauthorized();
    const revision = z.number().int().positive().parse(req.body.revision);
    const filter = { _id: id.parse(req.params.id), workerId: req.worker.sub, revision, acceptedAt: null };
    const contract = await TalentRequestContract.findOne(filter);
    if (!contract) throw new AppError('Contract changed or was already accepted. Refresh the list.', 409, 'CONTRACT_CHANGED');
    const worker = await Worker.findById(req.worker.sub).select('email');
    if (!worker) throw Errors.NotFound('Talent');
    const signature = readContractSignature(req.body?.signature, Boolean(contract.terms), 4, worker.email, String(revision));
    const row = await TalentRequestContract.findOneAndUpdate(filter, { $set: { acceptedAt: new Date(), ...(signature ? { signature } : {}) } }, { new: true });
    if (!row) throw new AppError('Contract changed or was already accepted. Refresh the list.', 409, 'CONTRACT_CHANGED');
    void queueAdminDashboardEmail('Talent signed contract: ' + contract.projectTitle,
      (signature?.fullName || worker.email) + ' accepted the contract.', contract.requestId)
      .catch(error => logger.error('Talent contract acceptance email failed', error));
    ok(res, row);
  } catch (error) { next(error); }
}
