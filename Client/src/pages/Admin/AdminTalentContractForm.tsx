import { useEffect, useRef, useState } from 'react';
import { api, normalizeError, unwrapApiData } from '../../api/client';
import { TalentContractIdentity, ViewContractSignature, type TalentContractTerms } from '../../components/ContractSignatureDialog';
import AppLoader, { AppLoaderWheel } from '../../components/common/AppLoader';

type Contract = {
  talentName: string; role: string; email: string; phone?: string; country?: string;
  kycStatus?: string; contractId: string; currency: string; agreedAmount: number; scope: string;
  version: number; accepted: boolean; canSend: boolean; terms?: Partial<TalentContractTerms>;
};

export default function AdminTalentContractForm({ projectId, requestId, workerId, onClose }: {
  projectId?: string; requestId: string; workerId: string; onClose: () => void;
}) {
  const endpoint = projectId
    ? '/admin/projects/' + projectId + '/talent-contract/' + workerId
    : '/admin/talent-requests/' + requestId + '/talent-contract/' + workerId;
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [data, setData] = useState<Contract | null>(null);
  const [terms, setTerms] = useState<TalentContractTerms>({
    companyName: '', jobRole: '', startDate: '', endDate: '', workLocation: '', timeZone: 'Asia/Kolkata',
  });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    void api.get(endpoint).then(result => {
      if (!active) return;
      const contract = unwrapApiData<Contract>(result.data);
      setData(contract);
      setTerms({
        companyName: contract.terms?.companyName ?? '',
        jobRole: contract.terms?.jobRole ?? contract.role ?? '',
        startDate: contract.terms?.startDate ?? '',
        endDate: contract.terms?.endDate ?? '',
        workLocation: contract.terms?.workLocation ?? '',
        timeZone: contract.terms?.timeZone ?? 'Asia/Kolkata',
        conditions: contract.terms?.conditions ?? '',
      });
    }).catch(reason => { if (active) setError(normalizeError(reason).message); });
    return () => { active = false; };
  }, [endpoint]);

  async function send() {
    if (!data || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await api.post(endpoint, { terms, scope: data.scope, agreedAmount: data.agreedAmount, version: data.version, currency: data.currency });
      setSent(true);
    } catch (reason) {
      setError(normalizeError(reason).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="atd-talent-contract" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header><div><small>TALENT CONTRACT</small><h2>{data?.talentName || 'Talent contract'}</h2></div>
      <button type="button" aria-label="Close talent contract" disabled={busy} onClick={onClose}>&times;</button>
    </header>
    {error && <p role="alert" className="atd-contract-error">{error}</p>}
    {!data && !error && <AppLoader variant="compact" label="Loading contract" />}
    {sent && <p role="status" className="atd-contract-success">Contract sent to this talent for approval.</p>}
    {data && !sent && <>
      <TalentContractIdentity contractId={data.contractId} identity={{ ...data, name: data.talentName }} />
      {data.accepted && <p className="atd-contract-success">Talent contract approved. <ViewContractSignature endpoint={projectId
        ? '/admin/projects/' + projectId + '/contract-signature/' + workerId
        : endpoint + '/signature'} /></p>}
      {!data.accepted && !data.canSend && <p className="atd-contract-error">{projectId ? 'Send the client contract first and wait for client acceptance.' : 'This talent cannot receive a contract.'}</p>}
      <form onSubmit={event => { event.preventDefault(); void send(); }}>
        <fieldset className="contract-form-grid" disabled={busy || data.accepted || !data.canSend}>
          <label>Client company name<input required value={terms.companyName} onChange={event => setTerms({ ...terms, companyName: event.target.value })} /></label>
          <label>Job role<input required value={terms.jobRole} onChange={event => setTerms({ ...terms, jobRole: event.target.value })} /></label>
          <label>Start date<input type="date" required max={terms.endDate || undefined} value={terms.startDate} onChange={event => setTerms({ ...terms, startDate: event.target.value })} /></label>
          <label>End date<input type="date" required min={terms.startDate || undefined} value={terms.endDate} onChange={event => setTerms({ ...terms, endDate: event.target.value })} /></label>
          <label>Work location<select required value={terms.workLocation} onChange={event => setTerms({ ...terms, workLocation: event.target.value })}>
            <option value="">Choose location</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option>
          </select></label>
          <label>Working time zone<input required placeholder="Asia/Kolkata" value={terms.timeZone} onChange={event => setTerms({ ...terms, timeZone: event.target.value })} /></label>
          <label>Currency<select disabled={Boolean(projectId)} value={data.currency} onChange={event => setData({ ...data, currency: event.target.value })}><option>USD</option><option>INR</option><option>AED</option></select></label>
          <label>Agreed amount ({data.currency})<input type="number" min="0.01" step="0.01" required value={data.agreedAmount || ''} onChange={event => setData({ ...data, agreedAmount: Number(event.target.value) })} /></label>
          <label className="contract-form-wide">Scope of work<textarea rows={4} required minLength={3} maxLength={10000} value={data.scope} onChange={event => setData({ ...data, scope: event.target.value })} /></label>
          <label className="contract-form-wide">Terms and conditions<textarea rows={5} required maxLength={6000} placeholder="Enter confidentiality, intellectual property and engagement terms" value={terms.conditions ?? ''} onChange={event => setTerms({ ...terms, conditions: event.target.value })} /></label>
          <footer className="contract-form-wide"><button type="button" onClick={onClose}>Cancel</button>
            <button type="submit">{busy ? <><AppLoaderWheel compact /> Sending</> : 'Send for talent approval'}</button></footer>
        </fieldset>
      </form>
    </>}
  </dialog>;
}
