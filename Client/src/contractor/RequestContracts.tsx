import { useEffect, useState } from 'react';
import { contractorApi } from './api/contractor.api';
import { documentError } from '../api/documents.api';
import ContractSignatureDialog, {
  TalentContractDetails, TalentContractIdentity, talentAgreements,
  type SignatureInput, type TalentContractTerms, type TalentIdentity,
} from '../components/ContractSignatureDialog';

type Contract = {
  _id: string; projectTitle: string; scope: string; deliverables: string[]; paymentTerms: string;
  agreedAmount: number; currency: string; sentAt: string; acceptedAt: string | null; revision: number;
  terms?: TalentContractTerms; talentIdentity?: TalentIdentity;
};

export default function RequestContracts({ readOnly = false }: { readOnly?: boolean }) {
  const [rows, setRows] = useState<Contract[]>([]);
  const [error, setError] = useState('');
  const [signing, setSigning] = useState<Contract | null>(null);
  useEffect(() => {
    if (readOnly) return;
    let active = true;
    const load = () => void contractorApi.get('/request-contracts').then(result => {
      if (active) { setRows(result.data.data); setError(''); }
    }).catch(reason => { if (active) setError(documentError(reason)); });
    load();
    const timer = window.setInterval(load, 20000);
    return () => { active = false; window.clearInterval(timer); };
  }, [readOnly]);

  async function accept(row: Contract, signature: SignatureInput) {
    const result = await contractorApi.post('/request-contracts/' + row._id + '/accept', { revision: row.revision, signature });
    setRows(current => current.map(contract => contract._id === row._id ? { ...contract, ...result.data.data } : contract));
  }

  return <section aria-label="Contracts sent by admin">
    {error && <p role="alert" className="ctp-error">{error}</p>}
    {rows.map(row => <article key={row._id} data-update-resource={'request-contract:' + row._id} id={'request-contract-' + row._id} className="cd-card ctp-card">
      <div className="ctp-project-heading"><h3>{row.projectTitle}</h3><span className={row.acceptedAt ? 'ctp-contract-status accepted' : 'ctp-contract-status'}>{row.acceptedAt ? 'Contract accepted' : 'Awaiting your acceptance'}</span></div>
      <TalentContractIdentity identity={row.talentIdentity} contractId={row._id} />
      <TalentContractDetails terms={row.terms} />
      <div className="ctp-details">
        <div><small>Agreed amount</small><strong>{row.currency} {row.agreedAmount.toLocaleString()}</strong></div>
        <div><small>Sent date</small><strong>{new Date(row.sentAt).toLocaleDateString()}</strong></div>
      </div>
      <h4>Scope of work</h4>
      <p style={{ whiteSpace: 'pre-wrap' }}>{row.scope}</p>
      {row.deliverables.length > 0 && <><h4>Deliverables</h4><ul>{row.deliverables.map((item, index) => <li key={index}>{item}</li>)}</ul></>}
      {row.paymentTerms && <><h4>Payment terms</h4><p style={{ whiteSpace: 'pre-wrap' }}>{row.paymentTerms}</p></>}
      {row.acceptedAt ? <p className="ctp-success">Accepted on {new Date(row.acceptedAt).toLocaleString()}</p>
        : <div className="ctp-accept"><button type="button" disabled={readOnly} onClick={() => setSigning(row)}>Accept contract</button></div>}
    </article>)}
    {signing && <ContractSignatureDialog title={signing.projectTitle} agreements={talentAgreements} onClose={() => setSigning(null)} onSubmit={signature => accept(signing, signature)} />}
  </section>;
}
