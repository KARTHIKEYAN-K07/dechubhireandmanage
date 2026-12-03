import { useEffect, useRef, useState } from 'react';
import AppLoader, { AppLoaderWheel } from './common/AppLoader';
import { api, normalizeError, unwrapApiData } from '../api/client';
import './contract-signature.css';

export type SignatureInput = { fullName: string; method: 'drawn' | 'uploaded'; image: string; agreements: boolean[] };
export type ClientContractTerms = { companyName: string; clientName: string; frequency: string; serviceFee: number };
export type TalentContractTerms = { companyName: string; jobRole: string; startDate: string; endDate: string; workLocation: string; timeZone: string; conditions?: string };
export const paymentFrequencies: Record<string, string> = { weekly: 'Weekly', biweekly: 'Biweekly', monthly: 'Monthly', on_completion: 'On project completion' };
export const talentAgreements = [
  'I agree to the confidentiality and non-disclosure terms.',
  'I agree to the intellectual property ownership terms.',
  'I acknowledge the independent contractor engagement terms.',
  'I have read and agree to the complete contract conditions.',
];
export const clientAgreements = ['I have reviewed and accept this contract.'];

const locationLabels: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };
export type TalentIdentity = { name: string; email: string; phone?: string | null; country?: string; kycStatus?: string };

export function TalentContractIdentity({ identity, contractId }: { identity?: TalentIdentity; contractId: string }) {
  const status = identity?.kycStatus?.replace(/_/g, ' ');
  return <dl className="contract-terms-grid">
    {[
      ['Name', identity?.name], ['Email', identity?.email], ['Phone', identity?.phone],
      ['Country', identity?.country], ['KYC status', status], ['Contract ID', contractId],
    ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Not provided'}</dd></div>)}
  </dl>;
}

export function TalentContractDetails({ terms }: { terms?: Partial<TalentContractTerms> }) {
  if (!terms) return null;
  return <><dl className="contract-terms-grid">
    {[
      ['Client company', terms.companyName], ['Job role', terms.jobRole],
      ['Start date', terms.startDate], ['End date', terms.endDate],
      ['Work location', terms.workLocation ? (locationLabels[terms.workLocation] ?? terms.workLocation) : ''],
      ['Working time zone', terms.timeZone],
    ].filter(([,value]) => value).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>{terms.conditions && <><h4>Terms and conditions</h4><p className="contract-conditions">{terms.conditions}</p></>}</>;
}

export default function ContractSignatureDialog({ title, agreements, onClose, onSubmit }: {
  title: string; agreements: string[]; onClose: () => void; onSubmit: (input: SignatureInput) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const uploadReader = useRef<FileReader | null>(null);
  const lock = useRef(false);
  const [method, setMethod] = useState<SignatureInput['method']>('drawn');
  const [fullName, setFullName] = useState('');
  const [checks, setChecks] = useState(agreements.map(() => false));
  const [drawn, setDrawn] = useState(false);
  const [image, setImage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  function draw(event: React.PointerEvent<HTMLCanvasElement>, start: boolean) {
    if (busy || (!start && pointer.current !== event.pointerId)) return;
    const target = event.currentTarget;
    const context = target.getContext('2d');
    if (!context) return;
    const rect = target.getBoundingClientRect();
    const x = (event.clientX - rect.left) * target.width / rect.width;
    const y = (event.clientY - rect.top) * target.height / rect.height;
    if (start) {
      pointer.current = event.pointerId;
      target.setPointerCapture(event.pointerId);
      context.beginPath();
      context.moveTo(x, y);
    }
    context.strokeStyle = '#17243d';
    context.lineWidth = 3;
    context.lineCap = 'round';
    context.lineTo(x + (start ? 0.1 : 0), y);
    context.stroke();
    setDrawn(true);
  }

  async function upload(file?: File) {
    uploadReader.current?.abort();
    uploadReader.current = null;
    setImage('');
    setError('');
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 200_000) {
      setError('Choose a PNG or JPEG under 200 KB.');
      return;
    }
    const reader = new FileReader();
    uploadReader.current = reader;
    reader.onload = () => { if (uploadReader.current === reader) setImage(String(reader.result || '')); };
    reader.onerror = () => { if (uploadReader.current === reader) setError('Could not read the signature image.'); };
    reader.readAsDataURL(file);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current || !checks.every(Boolean)) return;
    const signature = method === 'drawn' ? drawn && canvas.current?.toDataURL('image/png') : image;
    if (!signature || fullName.trim().length < 2) { setError('Enter your full name and add a signature.'); return; }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await onSubmit({ fullName: fullName.trim(), method, image: signature, agreements: checks });
      onClose();
    } catch (reason) { setError(normalizeError(reason).message); }
    finally { lock.current = false; setBusy(false); }
  }

  return <dialog ref={dialog} className="bridge-signature-dialog" aria-label="Sign contract" onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <form onSubmit={event => void submit(event)}>
      <h2>Sign contract</h2><p>{title}</p>
      <fieldset disabled={busy}>
        <label>Full name<input autoComplete="name" required maxLength={120} value={fullName} onChange={event => setFullName(event.target.value)} /></label>
        {agreements.map((agreement, index) => <label className="bridge-signature-agreement" key={agreement}>
          <input type="checkbox" checked={checks[index]} onChange={event => setChecks(current => current.map((value, i) => i === index ? event.target.checked : value))} />{agreement}
        </label>)}
        <div className="bridge-signature-actions" role="group" aria-label="Signature method">
          <button type="button" aria-pressed={method === 'drawn'} onClick={() => { setMethod('drawn'); setError(''); }}>Draw signature</button>
          <button type="button" aria-pressed={method === 'uploaded'} onClick={() => { setMethod('uploaded'); setDrawn(false); setError(''); }}>Upload signature</button>
        </div>
        {method === 'drawn' ? <>
          <canvas ref={canvas} width={640} height={180} aria-label="Draw your signature with a mouse or finger"
            onPointerDown={event => draw(event, true)} onPointerMove={event => draw(event, false)}
            onPointerUp={() => { pointer.current = null; }} onPointerCancel={() => { pointer.current = null; }} />
          <button type="button" onClick={() => { const target = canvas.current; target?.getContext('2d')?.clearRect(0, 0, target.width, target.height); setDrawn(false); }}>Clear</button>
        </> : <label>Signature image (PNG or JPEG, up to 200 KB)
          <input type="file" accept="image/png,image/jpeg" onChange={event => void upload(event.target.files?.[0])} />
          {image && <img src={image} alt="Signature preview" />}
        </label>}
      </fieldset>
      {error && <p className="bridge-signature-error" role="alert">{error}</p>}
      <footer className="bridge-signature-actions">
        <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" disabled={busy || !checks.every(Boolean) || (method === 'drawn' ? !drawn : !image)}>
          {busy ? <><AppLoaderWheel compact /> Submitting</> : 'Sign and submit for approval'}
        </button>
      </footer>
    </form>
  </dialog>;
}

type SavedSignature = SignatureInput & { signedAt: string; email: string; version: string };
export function ViewContractSignature({ endpoint }: { endpoint: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<SavedSignature | null>(null);
  const [error, setError] = useState('');
  function open() {
    setError('');
    setData(null);
    dialog.current?.showModal();
    void api.get(endpoint).then(response => setData(unwrapApiData<SavedSignature>(response.data)))
      .catch(reason => setError(normalizeError(reason).message));
  }
  return <>
    <button type="button" className="bridge-view-signature" onClick={open}>View signature</button>
    <dialog ref={dialog} className="bridge-signature-dialog" aria-label="Saved signature" onClose={() => setData(null)}>
      <h2>Saved signature</h2>
      {error ? <p role="alert">{error}</p> : data ? <>
        <img src={data.image} alt={'Signature of ' + data.fullName} />
        <p><strong>{data.fullName}</strong><br />{data.email}</p>
        <p>{data.method === 'drawn' ? 'Drawn' : 'Uploaded'} · {new Date(data.signedAt).toLocaleString()} · Version {data.version}</p>
      </> : <AppLoader variant="compact" label="Loading signature" />}
      <button type="button" autoFocus onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </>;
}
