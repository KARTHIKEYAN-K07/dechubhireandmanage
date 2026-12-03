import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ContractorProfile } from './types/contractor.types';
import { contractorApi, uploadContractorProfileImage } from './api/contractor.api';
import { documentError } from '../api/documents.api';
import VerificationDocuments from './VerificationDocuments';
import './talent-profile.css';

type Row = Record<string, string>;
type Field = { key: string; label: string; type?: 'date' | 'url' | 'textarea' | 'image'; options?: string[]; max?: number };
type Details = Record<string, Row | Row[]>;
type Section = { id: string; title: string; fields: Field[]; repeated?: boolean; limit?: number };

const sections: Section[] = [
  { id: 'experience', title: 'Work experience', repeated: true, fields: [
    { key: 'company', label: 'Company' }, { key: 'designation', label: 'Designation' },
    { key: 'duration', label: 'Duration' }, { key: 'responsibilities', label: 'Responsibilities', type: 'textarea' },
    { key: 'achievements', label: 'Achievements', type: 'textarea' },
  ] },
  { id: 'education', title: 'Education', repeated: true, fields: [
    { key: 'degree', label: 'Degree' }, { key: 'institution', label: 'Institution' },
    { key: 'specialization', label: 'Specialization' }, { key: 'graduationYear', label: 'Graduation year', max: 4 },
  ] },
  { id: 'certifications', title: 'Certifications', repeated: true, fields: [
    { key: 'name', label: 'Certificate name' }, { key: 'issuer', label: 'Issuing organization' },
    { key: 'credentialLink', label: 'Credential link', type: 'url' }, { key: 'expiryDate', label: 'Expiry date', type: 'date' },
  ] },
  { id: 'languages', title: 'Languages', repeated: true, fields: [
    { key: 'language', label: 'Language', max: 50 },
    { key: 'proficiency', label: 'Proficiency', options: ['Basic', 'Conversational', 'Professional', 'Fluent', 'Native'] },
  ] },
  { id: 'preferences', title: 'Work preferences', fields: [
    { key: 'location', label: 'Work arrangement', options: ['Remote', 'Hybrid', 'On-site'] },
    { key: 'employment', label: 'Employment type', options: ['Full-time', 'Part-time'] },
  ] },
  { id: 'availability', title: 'Availability & rates', fields: [
    { key: 'noticePeriod', label: 'Notice period' },
    { key: 'workingHours', label: 'Working hours' }, { key: 'weeklyAvailability', label: 'Weekly availability' },
    { key: 'currency', label: 'Preferred currency (3-letter code)', max: 3 },
  ] },
  { id: 'social', title: 'Social profiles', fields: [
    { key: 'linkedin', label: 'LinkedIn', type: 'url' }, { key: 'github', label: 'GitHub', type: 'url' },
    { key: 'behance', label: 'Behance', type: 'url' }, { key: 'dribbble', label: 'Dribbble', type: 'url' },
    { key: 'website', label: 'Personal website', type: 'url' },
    { key: 'other', label: 'Other link', type: 'url' },
  ] },
];

function Card({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="talent-profile-card" id={`talent-profile-${id}`}>
    <header><h2>{title}</h2>{action}</header>
    {children}
  </section>;
}

function DeleteEntry({ label, onDelete }: { label: string; onDelete: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button className="talent-profile-entry-delete" type="button" aria-label={'Delete ' + label}
      onClick={() => dialog.current?.showModal()}>×</button>
    <dialog className="talent-profile-delete-dialog" ref={dialog} aria-label={'Delete ' + label}>
      <h3>Delete {label}?</h3>
      <p>Save the section to apply this change.</p>
      <div className="talent-profile-actions">
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="talent-profile-confirm-delete" onClick={() => {
          dialog.current?.close();
          onDelete();
        }}>Delete</button>
      </div>
    </dialog>
  </>;
}

function DetailFields({ section, value, onSave, children }: {
  section: Section; value?: Row | Row[]; onSave?: (value: Row | Row[]) => Promise<void>; children?: ReactNode;
}) {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  const empty = () => Object.fromEntries(section.fields.map(field => [field.key, '']));
  const [draft, setDraft] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || !onSave || busy || uploading) return;
    const normalized = draft.map(row => ({ ...empty(), ...row }));
    setBusy(true);
    setError('');
    try {
      await onSave(section.repeated ? normalized.filter(row => Object.values(row).some(value => value.trim())) : normalized[0]);
      setDraft(null);
    } catch (reason) { setError(documentError(reason)); }
    finally { setBusy(false); }
  }

  const canClearField = (key: string) => ['preferences', 'availability', 'social'].includes(section.id)
    || ['phone', 'profilePhotoUrl', 'bannerImageUrl', 'monthlyRate'].includes(key);

  return <Card id={section.id} title={section.title} action={onSave && !draft && <button type="button" disabled={busy} onClick={() => {
    setError('');
    setDraft(rows.length ? rows.map(row => ({ ...row })) : [empty()]);
  }}>Edit</button>}>
    {children}
    {!draft && error && <p className="talent-profile-error" role="alert">{error}</p>}
    {draft ? <form className={'talent-profile-' + section.id + '-form'} onSubmit={submit}>
      <fieldset disabled={busy || uploading} className="talent-profile-fieldset">
        {draft.map((row, index) => <div className="talent-profile-fields" key={index}>
          {section.repeated && <div className="talent-profile-entry-tools">
            <DeleteEntry label={Object.values(row).find(Boolean)?.slice(0, 60) || 'this entry'}
              onDelete={() => setDraft(current => current?.filter((_, position) => position !== index) ?? null)} />
          </div>}
          {section.fields.map(field => {
            const update = (value: string) => setDraft(draft.map((item, position) => position === index
              ? { ...item, [field.key]: field.key === 'currency' ? value.toUpperCase() : value } : item));
            const canClear = canClearField(field.key);
            const inputId = section.id + '-' + index + '-' + field.key;
            return <div className="talent-profile-field" key={field.key} data-profile-field={field.key}>
              <label htmlFor={inputId}>{field.label}</label>
              <div className="talent-profile-input-wrap">
              {field.type === 'image' ? <>
                {row[field.key] && <img className="talent-profile-edit-image" src={row[field.key]} alt="" />}
                <input id={inputId} type="file" accept="image/*" onChange={async event => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setUploading(true);
                  setError('');
                  try { update(await uploadContractorProfileImage(file)); }
                  catch (reason) { setError(documentError(reason)); }
                  finally { setUploading(false); }
                }} />
              </> : field.options ? <select id={inputId} value={row[field.key] ?? ''} onChange={event => update(event.target.value)}>
                <option value="">Select</option>
                {field.options.map(option => <option key={option}>{option}</option>)}
              </select> : field.type === 'textarea' ? <textarea id={inputId} rows={3} maxLength={field.max ?? 2000} value={row[field.key] ?? ''} onChange={event => update(event.target.value)} />
                : <input id={inputId} type={field.type ?? 'text'} pattern={field.key === 'currency' ? '[A-Z]{3}' : field.key === 'graduationYear' ? '[0-9]{4}' : undefined} maxLength={field.max ?? (field.type === 'url' ? 500 : 200)} value={row[field.key] ?? ''} onChange={event => update(event.target.value)} />}
              {canClear && row[field.key] && <DeleteEntry label={field.label} onDelete={() => update('')} />}
              </div>
            </div>;
          })}
        </div>)}
        {error && <p className="talent-profile-error" role="alert">{error}</p>}
        <div className="talent-profile-actions">
          {section.repeated && draft.length < (section.limit ?? (section.id === 'languages' ? 8 : 20)) && <button className="talent-profile-add-entry" type="button" onClick={() => setDraft([...draft, empty()])}>{section.id === 'languages' ? '+ Add language' : 'Add entry'}</button>}
          <button type="submit">{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
        </div>
      </fieldset>
    </form> : rows.some(row => Object.values(row).some(Boolean)) ? rows.map((row, index) => (
      <dl className="talent-profile-entry" key={index}>
        {section.fields.filter(field => row[field.key]).map(field => (
        <div key={field.key} data-profile-field={field.key}><dt>{field.label}</dt><dd>{field.type === 'image' ? <img className="talent-profile-edit-image" src={row[field.key]} alt="" /> : field.type === 'url'
          ? <a href={row[field.key]} target="_blank" rel="noreferrer">{row[field.key]}</a> : row[field.key]}
        </dd></div>
      ))}</dl>
    )) : <p className="talent-profile-muted">Not added yet.</p>}
  </Card>;
}

function SkillsCard({ skills, onSave }: { skills: string[]; onSave?: (skills: string[]) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!onSave || draft === null || saving) return;
    const next = [...new Set(draft.split(/[,\n]/).map(skill => skill.trim()).filter(Boolean))];
    if (next.length > 30 || next.some(skill => skill.length > 50)) {
      setError('Enter up to 30 skills, with at most 50 characters per skill.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(next);
      setDraft(null);
    } catch (reason) { setError(documentError(reason)); }
    finally { setSaving(false); }
  }

  return <Card id="skills" title="Skills & expertise" action={onSave && draft === null && <button type="button" disabled={saving} onClick={() => {
    setDraft(skills.join(', '));
    setError('');
  }}>Edit</button>}>
    {draft === null ? <>
      <div className="cd-profile-skill-cloud">{skills.length ? skills.map(skill =>
        <span className="cd-profile-skill-pill" key={skill}>{skill}</span>) : <p>Not added yet.</p>}</div>
      {error && <p className="talent-profile-error" role="alert">{error}</p>}
    </> : <form onSubmit={submit}>
      <fieldset disabled={saving} className="talent-profile-fieldset">
        <div className="cd-profile-skill-cloud">
          {[...new Set(draft.split(/[,\n]/).map(skill => skill.trim()).filter(Boolean))].map(skill =>
            <span className="cd-profile-skill-pill talent-profile-editable-skill" key={skill}>
              {skill}<DeleteEntry label={skill} onDelete={() => setDraft(current =>
                current?.split(/[,\n]/).map(value => value.trim()).filter(value => value && value !== skill).join(', ') ?? null)} />
            </span>)}
        </div>
        <div className="talent-profile-fields"><label>Skills (separate with commas or new lines)
          <textarea autoFocus rows={3} value={draft} onChange={event => setDraft(event.target.value)} />
        </label></div>
        {error && <p className="talent-profile-error" role="alert">{error}</p>}
        <div className="talent-profile-actions">
          <button type="submit">{saving ? 'Saving…' : 'Save skills'}</button>
          <button type="button" onClick={() => setDraft(null)}>Cancel</button>
        </div>
      </fieldset>
    </form>}
  </Card>;
}

export default function TalentProfileSections({ profile, readOnly, onSaveSection, onSaveSkills, summary, rate }: {
  profile: ContractorProfile; readOnly: boolean; onSaveSection: (data: Partial<ContractorProfile>) => Promise<void>; onSaveSkills: (skills: string[]) => Promise<void>; summary: string; rate: string;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [loadError, setLoadError] = useState('');
  const [active, setActive] = useState('overview');
  const contentRef = useRef<HTMLDivElement>(null);
  const [resumeError, setResumeError] = useState('');
  const [resumeBusy, setResumeBusy] = useState(false);
  const [preview, setPreview] = useState('');

  useEffect(() => {
    if (readOnly) return;
    let current = true;
    contractorApi.get('/me/profile/details').then(({ data }) => {
      if (!current) return;
      setDetails(data.data.details);
      setPhone(data.data.phone ?? '');
      setResumeName(data.data.resumeName);
    }).catch(error => { if (current) setLoadError(documentError(error)); });
    return () => { current = false; };
  }, [readOnly]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const prefix = 'talent-profile-';
    const sections = Array.from(content.querySelectorAll<HTMLElement>(`:scope > [id^="${prefix}"]`));
    if (!sections.length) return;

    let frame: number | undefined;
    function updateActiveSection() {
      frame = undefined;
      const offset = parseFloat(window.getComputedStyle(sections[0]).scrollMarginTop) || 0;
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top > offset + 4) break;
        current = section;
      }
      const last = sections[sections.length - 1];
      const page = document.scrollingElement;
      const atBottom = page && page.scrollTop > 0 && page.scrollHeight - page.scrollTop - page.clientHeight <= 2;
      if (atBottom && last.getBoundingClientRect().top < window.innerHeight) current = last;
      setActive(current.id.slice(prefix.length));
    }

    function scheduleUpdate() {
      if (frame === undefined) frame = window.requestAnimationFrame(updateActiveSection);
    }

    updateActiveSection();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    const observer = new ResizeObserver(scheduleUpdate);
    sections.forEach(section => observer.observe(section));
    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      observer.disconnect();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [readOnly]);

  async function save(id: string, value: Row | Row[]) {
    const { data } = await contractorApi.patch('/me/profile/details', { [id]: value });
    setDetails(previous => ({ ...previous, [id]: data.data.details[id] }));
  }

  async function upload(file: File) {
    setResumeBusy(true);
    setResumeError('');
    try {
      const body = new FormData();
      body.append('resume', file);
      const { data } = await contractorApi.put('/me/profile/resume', body);
      setResumeName(data.data.fileName);
      setPreview('');
    } catch (error) { setResumeError(documentError(error)); }
    finally { setResumeBusy(false); }
  }

  async function openResume(download: boolean) {
    setResumeBusy(true);
    setResumeError('');
    try {
      const { data } = await contractorApi.get<Blob>('/me/profile/resume', { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      if (!download) { setPreview(url); return; }
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = resumeName ?? 'resume.pdf';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setResumeError('Could not open the résumé. Please try again.'); }
    finally { setResumeBusy(false); }
  }

  const nav = [
    ['overview', 'Overview'], ['personal', 'Personal details'], ['skills', 'Skills & expertise'],
    ...sections.slice(0, 4).map(section => [section.id, section.title]),
    ['portfolio', 'Portfolio'], ...sections.slice(4).flatMap(section => section.id === 'availability' ? [[section.id, section.title], ['marketplace-rate', 'Marketplace rate']] : [[section.id, section.title]]),
    ...(!readOnly ? [['verification', 'Verification'], ['documents', 'Documents']] : []), ['faq', 'FAQ'],
    ['reviews', 'Reviews'],
  ];
  const availabilityOptions = {
    available_now: 'Available now', this_week: 'Available this week', two_weeks: 'Available in two weeks',
    next_month: 'Available next month', not_available: 'Not available',
  };
  const saveSection = readOnly ? undefined : onSaveSection;
  return <div className="talent-profile-layout">
    <nav aria-label="Profile sections">
      {nav.map(([id, label]) => <a key={id} href={`#talent-profile-${id}`} aria-current={active === id ? 'location' : undefined}
        onClick={event => {
          event.preventDefault();
          setActive(id);
          document.getElementById(`talent-profile-${id}`)?.scrollIntoView({ block: 'start' });
        }}>{label}</a>)}
    </nav>
    <div className="talent-profile-content" ref={contentRef}>
      {loadError && <p role="alert" className="talent-profile-error">{loadError}</p>}
      <DetailFields section={{ id: 'overview', title: 'About me', fields: [
        { key: 'marketplaceBio', label: 'Profile summary', type: 'textarea', max: 600 },
        { key: 'marketplaceTitle', label: 'Professional title', max: 120 },
        { key: 'yearsOfExperience', label: 'Years of experience' },
        { key: 'responseTimeHours', label: 'Average response time (hours)' },
        { key: 'profilePhotoUrl', label: 'Profile photo', type: 'image' },
        { key: 'bannerImageUrl', label: 'Marketplace banner', type: 'image' },
      ] }} value={{
        marketplaceTitle: profile.marketplaceTitle.toLowerCase() === 'freelancer' ? '' : profile.marketplaceTitle,
        marketplaceBio: summary === 'No profile summary added yet.' ? '' : summary,
        yearsOfExperience: String(profile.yearsOfExperience ?? ''), responseTimeHours: String(profile.responseTimeHours ?? 2),
        profilePhotoUrl: profile.profilePhotoUrl ?? '', bannerImageUrl: profile.bannerImageUrl ?? '',
      }} onSave={saveSection && (value => {
        const row = value as Row;
        return saveSection({ ...row, marketplaceTitle: row.marketplaceTitle.trim() || undefined,
          marketplaceBio: row.marketplaceBio.trim() || undefined, yearsOfExperience: row.yearsOfExperience ? Number(row.yearsOfExperience) : undefined,
          responseTimeHours: Number(row.responseTimeHours) });
      })} />
      <DetailFields section={{ id: 'personal', title: 'Personal details', fields: [
        { key: 'firstName', label: 'First name', max: 50 }, { key: 'lastName', label: 'Last name', max: 50 },
        { key: 'phone', label: 'Contact number', max: 30 }, { key: 'country', label: 'Country', max: 80 },
        { key: 'city', label: 'City', max: 80 },
      ] }} value={{ firstName: profile.firstName, lastName: profile.lastName, phone, country: profile.country, city: profile.city }}
        onSave={saveSection && (async value => {
          const row = value as Row;
          await saveSection({ ...row, country: row.country || undefined, city: row.city || undefined });
          setPhone(row.phone);
        })}>
        <dl className="talent-profile-entry"><div><dt>Email</dt><dd>{profile.email}</dd></div></dl>
      </DetailFields>
      <SkillsCard skills={profile.skills ?? []} onSave={readOnly ? undefined : onSaveSkills} />
      {sections.slice(0, 4).map(section => <DetailFields key={section.id} section={section}
        value={details?.[section.id] ?? (section.id === 'languages' ? profile.languages?.map(language => ({ language, proficiency: '' })) : undefined)}
        onSave={!readOnly && details ? value => save(section.id, value) : undefined} />)}
      <DetailFields section={{ id: 'portfolio', title: 'Portfolio', repeated: true, limit: 12, fields: [
        { key: 'title', label: 'Project title', max: 120 }, { key: 'description', label: 'Description', type: 'textarea', max: 400 },
        { key: 'imageUrl', label: 'Project image', type: 'image' }, { key: 'projectLink', label: 'Live project link', type: 'url' },
        { key: 'tags', label: 'Tags (comma-separated)' },
      ] }} value={profile.portfolioProjects?.map(project => ({ ...project, projectLink: project.projectLink ?? '', tags: project.tags.join(', ') }))}
        onSave={saveSection && (value => saveSection({ portfolioProjects: (value as Row[]).map(row => ({
          title: row.title, description: row.description, imageUrl: row.imageUrl, projectLink: row.projectLink,
          tags: row.tags.split(',').map(tag => tag.trim()).filter(Boolean),
        })) }))} />
      {sections.slice(4).map(section => {
        if (section.id !== 'availability') return <DetailFields key={section.id} section={section} value={details?.[section.id]}
          onSave={!readOnly && details ? value => save(section.id, value) : undefined} />;
        return <DetailFields key={section.id} section={section} value={details?.[section.id] ?? { currency: profile.payCurrency ?? '' }}
          onSave={!readOnly && details ? value => save(section.id, value) : undefined} />;
      })}
      <DetailFields section={{ id: 'marketplace-rate', title: 'Marketplace rate', fields: [
        { key: 'availability', label: 'Availability', options: Object.values(availabilityOptions) },
        { key: 'monthlyRate', label: 'Expected monthly rate (' + profile.payCurrency + ')' },
      ] }} value={{ availability: availabilityOptions[profile.marketplaceAvailability], monthlyRate: String(profile.marketplaceMonthlyRate ?? '') }}
        onSave={saveSection && (value => {
          const row = value as Row;
          const availability = (Object.keys(availabilityOptions) as Array<keyof typeof availabilityOptions>)
            .find(key => availabilityOptions[key] === row.availability);
          return saveSection({ marketplaceAvailability: availability, marketplaceMonthlyRate: row.monthlyRate.trim() === '' ? null : Number(row.monthlyRate) });
        })}><p>{rate}</p></DetailFields>
      {!readOnly && <>
        <div id="talent-profile-verification" className="talent-profile-anchor"><VerificationDocuments /></div>
        <Card id="documents" title="Résumé">
          {resumeName && <p>{resumeName}</p>}
          <div className="talent-profile-actions">
            <label>{resumeName ? 'Replace résumé' : 'Upload résumé'}
              <input type="file" accept="application/pdf,.pdf" disabled={resumeBusy || !details} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }} />
            </label>
            {resumeName && <>
              <button type="button" disabled={resumeBusy} onClick={() => void openResume(false)}>Preview</button>
              <button type="button" disabled={resumeBusy} onClick={() => void openResume(true)}>Download</button>
            </>}
          </div>
          <p className="talent-profile-muted">PDF, up to 2 MB.</p>
          {resumeBusy && <p role="status">Working…</p>}
          {resumeError && <p role="alert" className="talent-profile-error">{resumeError}</p>}
          {preview && <><button type="button" onClick={() => setPreview('')}>Close preview</button>
            <iframe title="Résumé preview" src={preview} /></>}
        </Card>
      </>}
      <DetailFields section={{ id: 'faq', title: 'FAQ', repeated: true, limit: 12, fields: [
        { key: 'question', label: 'Question', max: 160 }, { key: 'answer', label: 'Answer', type: 'textarea', max: 500 },
      ] }} value={profile.faqItems?.map(({ question, answer }) => ({ question, answer }))} onSave={saveSection && (value => saveSection({
        faqItems: (value as Row[]).map(row => ({ question: row.question, answer: row.answer })),
      }))} />
      <Card id="reviews" title="Reviews"><p className="talent-profile-muted">No reviews to display.</p></Card>
    </div>
  </div>;
}
