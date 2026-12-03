import { paymentFrequencies } from '../../components/ContractSignatureDialog';
import ContractActivity from '../../components/ContractActivity';
import AppLoader, { AppLoaderWheel } from '../../components/common/AppLoader';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getTalentRequest, listMarketplaceCandidatesForAdmin, type AdminMarketplaceCandidateItem, type TalentRequestItem } from '../../api/admin.api';
import { createAdminProject, getAdminProjects, sendAdminProjectContract } from '../../api/projects.api';
import './admin-project-builder.css';

interface AdminProjectBuilderPageProps { requestId: string; onBack: () => void; }


export default function AdminProjectBuilderPage({ requestId, onBack }: AdminProjectBuilderPageProps) {
  const saving = useRef(false);
  const [savedProjectId, setSavedProjectId] = useState('');
  const [contractSent, setContractSent] = useState(false);
  const [contractVersion,setContractVersion]=useState(0);
  const [resending,setResending]=useState(false);
  const [activity,setActivity]=useState<import('../../components/ContractActivity').ContractActivityItem[]>([]);
  const [history,setHistory]=useState<import('../../api/projects.api').DeliveryProject['contractVersions']>([]);
  const [request, setRequest] = useState<TalentRequestItem | null>(null);
  const [candidates, setCandidates] = useState<AdminMarketplaceCandidateItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [title, setTitle] = useState(''); const [description, setDescription] = useState(''); const [scope, setScope] = useState('');
  const [clientName,setClientName] = useState('');
  const [startDate,setStartDate] = useState('');
  const [endDate,setEndDate] = useState('');
  const [deliverables,setDeliverables] = useState('');
  const [frequency,setFrequency] = useState('monthly');
  const [serviceFee,setServiceFee] = useState('0');
  const [budget, setBudget] = useState(''); const [currency, setCurrency] = useState<'USD' | 'INR' | 'AED'>('USD'); const [paymentTerms, setPaymentTerms] = useState('');
  const [loading, setLoading] = useState(true); const [working, setWorking] = useState(false); const [error, setError] = useState(''); const [success, setSuccess] = useState('');
  useEffect(() => { let active = true; void Promise.all([getTalentRequest(requestId), listMarketplaceCandidatesForAdmin({ requestId, perPage: 24 }), getAdminProjects(requestId)]).then(([detail, result, projects]) => { if (!active) return; setRequest(detail); setClientName([detail.contactFirstName,detail.contactLastName].filter(Boolean).join(' ')); setStartDate(detail.expectedStartDate?.slice(0,10) ?? ''); setEndDate(detail.expectedEndDate?.slice(0,10) ?? ''); setCandidates(result.items); setTitle(detail.projectName || detail.projectType || `${detail.companyName} project`); setDescription(detail.projectDescription || ''); setScope(detail.projectDescription || ''); setBudget(detail.budget || ''); const preselected = detail.clientSelectionSubmittedAt ? (detail.clientDecisions ?? []).filter(decision => decision.decision === 'accepted').map(decision => decision.workerId) : detail.workerId ? [detail.workerId] : (detail.shortlistedTalentProfiles ?? []).map((profile) => profile.workerId); setSelectedIds(preselected); const existing=projects.find(p=>p.talentRequestId===requestId); if(existing){setSavedProjectId(existing._id);setContractSent(Boolean(existing.contractSentAt));setContractVersion(existing.contractVersion||0);setHistory(existing.contractVersions||[]);setActivity(existing.contractActivity||[]);setTitle(existing.title);setDescription(existing.description);setScope(existing.scope);setBudget(String(existing.budget));setCurrency(existing.currency);setStartDate(existing.startDate?.slice(0,10) ?? '');setEndDate(existing.targetEndDate?.slice(0,10) ?? '');setDeliverables(existing.deliverables.join('\n'));if(existing.clientTerms){setClientName(existing.clientTerms.clientName);setFrequency(existing.clientTerms.frequency);setServiceFee(String(existing.clientTerms.serviceFee));}setPaymentTerms(existing.paymentTerms);setSelectedIds(existing.teamMembers.map(m=>m.workerId));} }).catch((reason: Error) => active && setError(reason.message)).finally(() => active && setLoading(false)); return () => { active = false; }; }, [requestId]);
  const selectedCandidates = useMemo(() => candidates.filter((candidate) => selectedIds.includes(candidate.workerId)), [candidates, selectedIds]);
  const toggleCandidate = (id: string) => { if (request?.clientSelectionSubmittedAt && !request.clientDecisions?.some(decision => decision.workerId === id && decision.decision === 'accepted')) return; setSelectedIds((ids) => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]); };
  useEffect(()=>{if(!success)return;const timer=setTimeout(()=>setSuccess(''),10000);return()=>clearTimeout(timer);},[success]);
  const save = async (sendNow: boolean) => {
    if (saving.current || (contractSent && !resending)) return;
    setError(''); setSuccess('');
    if (!contractSent || resending) {
      const problems: string[] = [];
      if (title.trim().length < 3 || title.trim().length > 180) problems.push('Project title must contain between 3 and 180 characters.');
      if (!clientName.trim()) problems.push('Enter the client name.');
      if (!startDate || !endDate || startDate > endDate) problems.push('Enter a valid start and end date.');
      if (!budget.trim() || !Number.isFinite(Number(budget)) || Number(budget) < 0 || !Number.isFinite(Number(serviceFee)) || Number(serviceFee) < 0) problems.push('Enter valid compensation and service fee amounts.');
      if (!scope.trim()) problems.push('Enter the scope of work.');
      if (paymentTerms.trim().length > 1200) problems.push('Payment terms must contain at most 1200 characters.');
      if (!selectedIds.length) problems.push('Select at least one delivery team member.');

      if (problems.length) { setError(problems.join(' ')); return; }
    }
    saving.current = true; setWorking(true);
    try {
      const terms = { companyName: request?.companyName || '', clientName: clientName.trim(), frequency, serviceFee: Number(serviceFee) };
      const fields = { title: title.trim(), description: description.trim() || scope.trim(), scope: scope.trim(), budget: Number(budget), currency,
        startDate: new Date(startDate).toISOString(), targetEndDate: new Date(endDate).toISOString(),
        paymentTerms: paymentFrequencies[frequency] || paymentTerms, deliverables: deliverables.split(/\r?\n/).map(value => value.trim()).filter(Boolean), clientTerms: terms };
      let projectId = savedProjectId;
      if (!contractSent) {
        const draft = await createAdminProject({ ...fields, draftId: projectId || undefined, talentRequestId: requestId, manualTalentContracts: true,
          teamMembers: selectedIds.map(workerId => ({workerId, role: candidates.find(candidate => candidate.workerId === workerId)?.role || 'Delivery team member'})),
        });
        projectId = draft._id;
        setSavedProjectId(projectId);
      }
      if (sendNow) { const sent = await sendAdminProjectContract(projectId, resending ? { ...fields, version: contractVersion } : undefined); setContractVersion(sent.contractVersion||0);setHistory(sent.contractVersions||[]);setActivity(sent.contractActivity||[]);setResending(false);setContractSent(true); setSuccess('Contract is available in the client dashboard. Email delivery is queued.'); }
      else setSuccess('Draft saved. Select Send for client approval when ready.');
    } catch (reason) {
      const failure = reason as {message?: string; fields?: Record<string,string>};
      setError([failure.message || 'Unable to save the project.', ...Object.entries(failure.fields||{}).map(([field,message])=>field.startsWith('teamMembers')?'Select at least one talent for this project.':message)].join(' '));
    } finally { saving.current = false; setWorking(false); }
  };
  if (loading) return <AppLoader label="Loading project builder" />;
  return <main className="apb-root"><header className="apb-header"><button type="button" onClick={onBack}>Back to request</button><div><span>Dechub Admin</span><h1>Build delivery project</h1><p>{request?.companyName || 'Client company'}: create the contract and delivery team before client acceptance.</p></div></header>{error ? <div role="alert" className="apb-alert error">{error}</div> : null}{success ? <div role="status" className="apb-alert success">{success}</div> : null}<fieldset className="apb-form-fields" disabled={working || (contractSent && !resending)}><div className="apb-grid"><section className="apb-card"><h2>Client contract</h2>
<div className="apb-row"><label>Company name<input value={request?.companyName ?? ''} readOnly /></label><label>Client name<input value={clientName} onChange={e=>setClientName(e.target.value)} /></label></div>
<div className="apb-row"><label>Start date<input type="date" value={startDate} onChange={e=>setStartDate(e.target.value)} /></label><label>End date<input type="date" min={startDate} value={endDate} onChange={e=>setEndDate(e.target.value)} /></label></div>
<label>Scope of work<textarea value={scope} onChange={e=>setScope(e.target.value)} /></label>
<label>Deliverables (optional, one per line)<textarea value={deliverables} onChange={e=>setDeliverables(e.target.value)} /></label>
<div className="apb-row"><label>Currency<select value={currency} onChange={e=>setCurrency(e.target.value as typeof currency)}><option>USD</option><option>INR</option><option>AED</option></select></label>
<label>Payment frequency<select value={frequency} onChange={e=>setFrequency(e.target.value)}>{Object.entries(paymentFrequencies).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label></div>
<div className="apb-row"><label>Total compensation<input type="number" min="0" step="0.01" value={budget} onChange={e=>setBudget(e.target.value)} /></label>
<label>Bridge service fee<input type="number" min="0" step="0.01" value={serviceFee} onChange={e=>setServiceFee(e.target.value)} /></label></div>
<p className="apb-total"><strong>Total cost</strong><span>{currency} {(Number(budget || 0) + Number(serviceFee || 0)).toLocaleString(undefined,{maximumFractionDigits:2})}</span></p>
</section>
<section className="apb-card"><h2>Talent details</h2><label>Add a talent<select value="" disabled={contractSent} onChange={e=>{if(e.target.value)toggleCandidate(e.target.value);}}><option value="">Select talent</option>
{candidates.filter(candidate=>!selectedIds.includes(candidate.workerId)&&(!request?.clientSelectionSubmittedAt||request.clientDecisions?.some(decision=>decision.workerId===candidate.workerId&&decision.decision==='accepted'))).map(candidate=><option key={candidate.workerId} value={candidate.workerId}>{candidate.name} | {candidate.role}</option>)}</select></label>
<div className="apb-team-list">{selectedIds.map(workerId=>{const candidate=selectedCandidates.find(item=>item.workerId===workerId);return <div key={workerId} className="apb-team-member selected"><div className="apb-member-identity"><strong>{candidate?.name || request?.shortlistedTalentProfiles?.find(item=>item.workerId===workerId)?.workerName || 'Selected talent'}</strong><small>{candidate?.role} {candidate?.location}</small></div><a className="apb-profile-link" href={'/marketplace/' + encodeURIComponent(workerId)} target="_blank" rel="noopener noreferrer">View profile</a><button type="button" disabled={contractSent} onClick={()=>toggleCandidate(workerId)}>Remove</button></div>;})}</div></section></div></fieldset>{!!history?.length && <details className="apb-card"><summary>Contract version history</summary>{history.map(v=><div key={v.version} style={{padding:12,borderBottom:'1px solid #e2e8f0'}}><strong>Version {v.version} | {v.title}</strong><p>{v.scope}</p><p>{v.currency} {v.budget} | {v.paymentTerms||'No payment terms'}</p><small>Sent {new Date(v.sentAt).toLocaleString()} | {v.acceptedAt?'Accepted '+new Date(v.acceptedAt).toLocaleString():'Not accepted'}</small></div>)}</details>}{!!savedProjectId&&<div className="apb-card apb-activity"><button type="button" onClick={()=>{void getAdminProjects(requestId).then(items=>{const project=items.find(p=>p._id===savedProjectId);if(project)setActivity(project.contractActivity||[]);}).catch(e=>setError((e as Error).message));}}>Refresh activity</button><ContractActivity items={activity}/></div>}<footer className="apb-actions"><button type="button" disabled={working} onClick={onBack}>Cancel</button><button type="button" disabled={working || contractSent} onClick={() => void save(false)}>{working ? <><AppLoaderWheel compact /> Saving...</> : 'Save draft'}</button><button type="button" className="primary" disabled={working} onClick={() => {if(contractSent&&!resending){setResending(true);setSuccess('Edit the contract below, then send the revised version for client acceptance.');return;}void save(true);}}>{working ? <><AppLoaderWheel compact /> { 'Saving and sending...' }</> : resending ? 'Send revised contract' : contractSent ? 'Resend contract' : 'Send for client approval'}</button></footer></main>;
}
