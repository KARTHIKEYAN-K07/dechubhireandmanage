import { storedSignatureSchema, type ContractSignature } from '../utils/contractSigning';
import type { PaymentProofFile } from '../services/paymentProofStorage.service';
import mongoose, { Document, Schema } from 'mongoose';

export type ProjectStatus =
  | 'draft'
  | 'contract_sent'
  | 'active'
  | 'payment_submitted'
  | 'completed'
  | 'cancelled';

export interface IProjectTeamMember {
  talentContract?: {scope:string;paymentTerms:string;deliverables:string[];sentAt:Date;terms?:Record<string,string>};
  agreedAmount?: number | null;
  workerId: mongoose.Types.ObjectId;
  role: string;
}

export interface IProject extends Document {
  deliveryMode:'client_managed'|'bridge_managed';
  manualTalentContracts?:boolean;
  _id: mongoose.Types.ObjectId;
  companyId: mongoose.Types.ObjectId;
  talentRequestId: mongoose.Types.ObjectId | null;
  title: string;
  description: string;
  scope: string;
  budget: number;
  currency: 'USD' | 'INR' | 'AED';
  paymentTerms: string;
  clientTerms?: { companyName:string;clientName:string;frequency:string;serviceFee:number;conditions:string };
  clientSignature?: ContractSignature;
  talentSignatures?: Array<{workerId: mongoose.Types.ObjectId; signature: ContractSignature}>;
  startDate: Date | null;
  targetEndDate: Date | null;
  deliverables: string[];
  teamMembers: IProjectTeamMember[];
  status: ProjectStatus;
  contractActivity: Array<{event:'sent'|'viewed'|'changes_requested'|'revised'|'accepted';version:number;at:Date;by:string;note?:string}>;
  contractVersion: number;
  contractVersions: Array<any>;
  contractSentAt: Date | null;
  clientAcceptedAt: Date | null;
  clientAcceptedBy: string | null;
  contractorAcceptances: Array<{ workerId: mongoose.Types.ObjectId; acceptedAt: Date; email: string }>;
  paymentMode: string | null;
  paymentProof: PaymentProofFile | null;
  paymentReference: string | null;
  paymentProofUrl: string | null;
  paymentSubmittedAt: Date | null;
  paymentVerifiedAt: Date | null;
  paymentVerifiedBy: string | null;
  completedAt: Date | null;
  deliveryCompletions: Array<{ workerId: mongoose.Types.ObjectId; completedAt: Date }>;
  deliveryCompletedAt: Date | null;
  createdByAdminEmail: string;
  createdAt: Date;
  updatedAt: Date;
}

const projectTeamMemberSchema = new Schema<IProjectTeamMember>(
  {
    workerId: { type: Schema.Types.ObjectId, ref: 'Worker', required: true },
    role: { type: String, required: true, trim: true, maxlength: 120 },
    agreedAmount: { type: Number, min: 0, default: null },
    talentContract: {type:new Schema({scope:{type:String,required:true},paymentTerms:{type:String,default:''},deliverables:[String],terms:Schema.Types.Mixed,sentAt:{type:Date,required:true}},{_id:false}),default:undefined},
  },
  { _id: false },
);

const projectSchema = new Schema<IProject>(
  {
    deliveryMode:{type:String,enum:['client_managed','bridge_managed'],default:'client_managed'},
    manualTalentContracts:{type:Boolean,default:false},
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    talentRequestId: { type: Schema.Types.ObjectId, ref: 'TalentRequest', default: null, index: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    description: { type: String, required: true, trim: true },
    scope: { type: String, required: true, trim: true },
    budget: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ['USD', 'INR', 'AED'], default: 'USD' },
    clientTerms: { type: Schema.Types.Mixed },
    clientSignature: { type: storedSignatureSchema, select: false },
    talentSignatures: { type: [new Schema({ workerId: Schema.Types.ObjectId, signature: storedSignatureSchema }, { _id: false })], select: false, default: undefined },
    paymentTerms: { type: String, default: '', trim: true, maxlength: 1200 },
    startDate: { type: Date, default: null },
    targetEndDate: { type: Date, default: null },
    deliverables: [{ type: String, trim: true, maxlength: 600 }],
    teamMembers: { type: [projectTeamMemberSchema], validate: [(value: IProjectTeamMember[]) => value.length > 0, 'At least one team member is required'] },
    status: { type: String, enum: ['draft', 'contract_sent', 'active', 'payment_submitted', 'completed', 'cancelled'], default: 'draft', index: true },
    contractActivity: {type:[new Schema({event:{type:String,enum:['sent','viewed','changes_requested','revised','accepted'],required:true},version:{type:Number,required:true},at:{type:Date,required:true},by:{type:String,required:true},note:{type:String,maxlength:2000}},{_id:false})],default:[]},
    contractVersion: { type: Number, default: 0 },
    contractVersions: { type: Schema.Types.Mixed, default: [] },
    contractSentAt: { type: Date, default: null },
    clientAcceptedAt: { type: Date, default: null },
    clientAcceptedBy: { type: String, default: null, trim: true },
    contractorAcceptances: { type: [new Schema({ workerId: { type: Schema.Types.ObjectId, ref: 'Worker', required: true }, acceptedAt: { type: Date, required: true }, email: { type: String, required: true } }, { _id: false })], default: [] },
    paymentMode: { type: String, default: null },
    paymentProof: { type: Schema.Types.Mixed, default: null, select: false },
    paymentReference: { type: String, default: null, trim: true, maxlength: 240 },
    paymentProofUrl: { type: String, default: null, trim: true, maxlength: 1000 },
    paymentSubmittedAt: { type: Date, default: null },
    paymentVerifiedAt: { type: Date, default: null },
    paymentVerifiedBy: { type: String, default: null, trim: true },
    deliveryCompletions: { type: [new Schema({ workerId: { type: Schema.Types.ObjectId, ref: 'Worker', required: true }, completedAt: { type: Date, required: true } }, { _id: false })], default: [] },
    deliveryCompletedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    createdByAdminEmail: { type: String, required: true, trim: true, lowercase: true },
  },
  { timestamps: true },
);

projectSchema.index({ companyId: 1, status: 1, createdAt: -1 });
projectSchema.index({ 'teamMembers.workerId': 1, status: 1 });

export const Project = mongoose.model<IProject>('Project', projectSchema);
