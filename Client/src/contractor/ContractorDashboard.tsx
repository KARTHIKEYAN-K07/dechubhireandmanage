import TalentProfileSections from './TalentProfileSections';
import {observeVisibleUpdates,updateResource} from '../components/updateVisibility';
import TalentHomeSections from './TalentHomeSections';
import { talentDashboardLink } from './talentRoutes';
import AppLoader, { AppLoaderWheel } from '../components/common/AppLoader';

import AttentionDot from '../components/AttentionDot';
import EquipmentSection from '../components/EquipmentSection';
import DashboardHelp from '../dashboard/components/DashboardHelp';

import BridgeLogo from '../components/common/BridgeLogo';
import ContractorNotificationPopup from './ContractorNotificationPopup';
import ContractorProfileReminder from './ContractorProfileReminder';
import SignOutButton from '../components/common/SignOutButton';


import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ContractorContract,
  ContractorInvoice,
  ContractorNotification,
  ContractorPage,
  ContractorProfile,


} from './types/contractor.types';
import {

  contractorTokenStore,
  getContractorNotifications,
  getContractorProfile,
  getMyContract,
  getMyInvoices,
  markContractorNotificationRead,

  updateContractorSkills,
  contractorApi,
} from './api/contractor.api';
import { imageBackground, resolveImageUrl } from '../utils/imageUrl';
import ProjectTasksPage from './ProjectTasksPage';
import WorkUpdatesPage from './WorkUpdatesPage';

interface ContractorDashboardProps {
  previewProfile?: ContractorProfile | null;
  onLogoutOverride?: () => void;
  initialPage?: ContractorPage;
  flashMessage?: string;
}

function getContractorPageFromQuery(initialPage: ContractorPage): ContractorPage {
  const tab = new URLSearchParams(window.location.search).get('tab')?.trim() ?? '';

  if (tab === 'contract') return 'contract';
  if (tab === 'equipment') return 'equipment';
  if (tab === 'projects') return 'projects';
  if (tab === 'work-updates') return 'work-updates';
  if (tab === 'invoices') return 'dashboard';
  if (tab === 'profile') return 'profile';
  if (tab === 'notifications') return 'notifications';
  if (tab === 'dashboard') return 'dashboard';

  return initialPage==='invoices'?'dashboard':initialPage;
}

const MARKETPLACE_AVAILABILITY_OPTIONS = [
  { value: 'available_now', label: 'Available now' },
  { value: 'this_week', label: 'Available this week' },
  { value: 'two_weeks', label: '2 weeks notice' },
  { value: 'next_month', label: 'Available next month' },
  { value: 'not_available', label: 'Not available' },
] as const;

const SKILL_SUGGESTIONS: string[] = [];

const DEFAULT_MARKETPLACE_TITLE = 'Freelancer';
const PROFILE_SUMMARY_PLACEHOLDER = 'Tell companies about your strongest skills and the kind of freelance work you want.';
const DEFAULT_MARKETPLACE_SUMMARIES = new Set([
  PROFILE_SUMMARY_PLACEHOLDER,
  'Experienced freelancer available for contract work.',
  'Self-signup freelancer profile',
]);

function inferOnboardingStepFromProfile(profile: Partial<ContractorProfile>): number {
  const hasPersonalDetails = Boolean(
    profile.dateOfBirth
    && profile.nationality?.trim()
    && profile.addressLine1?.trim()
    && profile.city?.trim()
    && profile.postalCode?.trim()
    && profile.country?.trim()
    && profile.taxId?.trim(),
  );

  if (!hasPersonalDetails) {
    return 1;
  }

  const hasKycSubmission = Boolean(profile.idType?.trim() && profile.idNumber?.trim());
  if (!hasKycSubmission) {
    return 2;
  }

  const hasPaymentDetails = Boolean(
    (profile.paymentMethod === 'wise' && profile.wiseEmail?.trim())
    || (profile.paymentMethod === 'paypal' && profile.paypalEmail?.trim())
    || (profile.paymentMethod === 'bank_transfer' && profile.bankName?.trim() && profile.accountNumber?.trim()),
  );

  if (!hasPaymentDetails) {
    return 3;
  }

  return 4;
}

function normalizeContractorProfile(profile: Partial<ContractorProfile>): ContractorProfile {
  const availabilityOption = MARKETPLACE_AVAILABILITY_OPTIONS.find(
    (option) => option.value === profile.marketplaceAvailability,
  );
  const inferredOnboardingStep = inferOnboardingStepFromProfile(profile);

  return {
    workerId: profile.workerId ?? '',
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    roleTitle: profile.roleTitle ?? '',
    companyName: profile.companyName ?? '',
    status: profile.status ?? '',
    kycStatus: profile.kycStatus ?? '',
    kycDocumentsSubmitted: Boolean(profile.kycDocumentsSubmitted),
    marketplaceProfileComplete: Boolean(profile.marketplaceProfileComplete),
    marketplaceMissingFields: profile.marketplaceMissingFields || [],
    marketplaceEligible: Boolean(profile.marketplaceEligible),
    kycSubmittedAt: profile.kycSubmittedAt ?? null,
    payRate: typeof profile.payRate === 'number' ? profile.payRate : 0,
    payCurrency: profile.payCurrency ?? 'USD',
    payFrequency: profile.payFrequency ?? 'monthly',
    skills: Array.isArray(profile.skills) ? profile.skills : [],
    marketplaceTitle: profile.marketplaceTitle ?? DEFAULT_MARKETPLACE_TITLE,
    yearsOfExperience: typeof profile.yearsOfExperience === 'number' ? profile.yearsOfExperience : null,
    marketplaceBio: profile.marketplaceBio ?? '',
    marketplaceAvailability: availabilityOption ? availabilityOption.value : 'available_now',
    marketplaceAvailabilityLabel: profile.marketplaceAvailabilityLabel ?? (availabilityOption?.label ?? 'Available now'),
    marketplaceRate: typeof profile.marketplaceRate === 'number' ? profile.marketplaceRate : 0,
    marketplaceMonthlyRate: profile.marketplaceMonthlyRate ?? null,
    city: profile.city ?? '',
    country: profile.country ?? '',
    responseTimeHours: typeof profile.responseTimeHours === 'number' ? profile.responseTimeHours : 2,
    languages: Array.isArray(profile.languages) ? profile.languages : [],
    profilePhotoUrl: profile.profilePhotoUrl ?? '',
    bannerImageUrl: profile.bannerImageUrl ?? '',
    profileOverview: profile.profileOverview ?? '',
    portfolioProjects: Array.isArray(profile.portfolioProjects)
      ? profile.portfolioProjects.map((project) => ({
          title: project.title ?? '',
          description: project.description ?? '',
          imageUrl: project.imageUrl ?? '',
          projectLink: project.projectLink ?? '',
          tags: Array.isArray(project.tags) ? project.tags : [],
        }))
      : [],
    servicePackages: Array.isArray(profile.servicePackages)
      ? profile.servicePackages.map((pkg) => ({
          name: pkg.name ?? '',
          price: typeof pkg.price === 'number' ? pkg.price : 0,
          description: pkg.description ?? '',
          deliveryDays: typeof pkg.deliveryDays === 'number' ? pkg.deliveryDays : 0,
          revisions: typeof pkg.revisions === 'number' ? pkg.revisions : 0,
          features: Array.isArray(pkg.features) ? pkg.features : [],
        }))
      : [],
    faqItems: Array.isArray(profile.faqItems)
      ? profile.faqItems.map((item) => ({ question: item.question ?? '', answer: item.answer ?? '' }))
      : [],
    onboardingStep:
      typeof profile.onboardingStep === 'number' && profile.onboardingStep > 0
        ? profile.onboardingStep
        : inferredOnboardingStep,
    dateOfBirth: profile.dateOfBirth ?? '',
    nationality: profile.nationality ?? '',
    addressLine1: profile.addressLine1 ?? '',
    addressLine2: profile.addressLine2 ?? '',
    state: profile.state ?? '',
    postalCode: profile.postalCode ?? '',
    taxId: profile.taxId ?? '',
    idType: profile.idType ?? '',
    idNumber: profile.idNumber ?? '',
    paymentMethod: profile.paymentMethod ?? '',
    wiseEmail: profile.wiseEmail ?? '',
    bankName: profile.bankName ?? '',
    accountNumber: profile.accountNumber ?? '',
    routingNumber: profile.routingNumber ?? '',
    swiftCode: profile.swiftCode ?? '',
    paypalEmail: profile.paypalEmail ?? '',
  };
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid #f1f4f9', fontSize: 13.5, gap: 18 }}>
      <span style={{ color: '#64748b' }}>{label}</span>
      <span style={{ fontWeight: 600, color: '#0f172a', textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function DashboardHome({ profile, onNavigate, notifications, readOnly, onAvailabilityChange }: {
  profile: ContractorProfile;
  notifications: ContractorNotification[];
  readOnly: boolean;
  onNavigate: (page: ContractorPage) => void;
  onAvailabilityChange: (value: 'available_now' | 'not_available') => Promise<void>;
}) {
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');

  async function selectAvailability(value: 'available_now' | 'not_available') {
    if (savingAvailability || profile.marketplaceAvailability === value) return;
    setSavingAvailability(true);
    setAvailabilityError('');
    try { await onAvailabilityChange(value); }
    catch { setAvailabilityError('Could not update your availability. Try again.'); }
    finally { setSavingAvailability(false); }
  }

  return <div className="cd-page th-home">
    <header className="th-welcome-row">
      <div><div className="cd-page-title">Welcome back, {profile.firstName}</div>
        <div className="cd-page-sub">{profile.roleTitle} at {profile.companyName}</div></div>
      {!readOnly && <div className="th-availability-controls">
        <div className="th-availability-buttons" role="group" aria-label="Talent availability" aria-busy={savingAvailability}>
          <button type="button" className="th-availability-yes" aria-pressed={profile.marketplaceAvailability === 'available_now'}
            disabled={savingAvailability} onClick={() => void selectAvailability('available_now')}>Available</button>
          <button type="button" className="th-availability-no" aria-pressed={profile.marketplaceAvailability === 'not_available'}
            disabled={savingAvailability} onClick={() => void selectAvailability('not_available')}>Not available</button>
        </div>
        {availabilityError && <p role="alert">{availabilityError}</p>}
      </div>}
    </header>
    <TalentHomeSections notifications={notifications} onNavigate={onNavigate} readOnly={readOnly} />
  </div>;
}

function SkillsPage({
  profile,
  onSave,
}: {
  profile: ContractorProfile;
  onSave: (skills: string[]) => Promise<void>;
}) {
  const [draftSkills, setDraftSkills] = useState<string[]>(profile.skills ?? []);
  const [newSkill, setNewSkill] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraftSkills(profile.skills ?? []);
  }, [profile.skills]);

  const availableSuggestions = useMemo(
    () => SKILL_SUGGESTIONS.filter((skill) => !draftSkills.some((item) => item.toLowerCase() === skill.toLowerCase())),
    [draftSkills],
  );

  const persistSkills = async (nextSkills: string[], successMessage: string) => {
    setDraftSkills(nextSkills);
    setSaving(true);
    setMessage('');
    setError('');
    try {
      await onSave(nextSkills);
      setMessage(successMessage);
    } catch (err) {
      setDraftSkills(profile.skills ?? []);
      setError((err as Error).message ?? 'Failed to update skills.');
    } finally {
      setSaving(false);
    }
  };

  const addSkill = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (draftSkills.some((skill) => skill.toLowerCase() === trimmed.toLowerCase())) {
      setNewSkill('');
      return;
    }

    const nextSkills = [...draftSkills, trimmed];
    setNewSkill('');
    await persistSkills(nextSkills, `"${trimmed}" added and saved.`);
  };

  const removeSkill = async (skillToRemove: string) => {
    const nextSkills = draftSkills.filter((skill) => skill !== skillToRemove);
    await persistSkills(nextSkills, `"${skillToRemove}" removed and saved.`);
  };

  const handleSave = async () => {
    await persistSkills(draftSkills, 'Skills updated successfully.');
  };

  return (
    <div className="cd-page">
      <div className="cd-page-title">Skills</div>
      <div className="cd-page-sub">Add and update the skills you want shown on your contractor profile.</div>

      <div className="cd-card" style={{ padding: '28px' }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: 18, alignItems: 'center' }}>
          <input
            className="cp-input"
            value={newSkill}
            onChange={(e) => setNewSkill(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void addSkill(newSkill);
              }
            }}
            placeholder="Add a skill like React, Node.js, UI Design"
            style={{ flex: 1 }}
          />
          <button type="button" className="cp-btn-primary" style={{ width: 'auto', padding: '0 20px' }} onClick={() => void addSkill(newSkill)} disabled={saving}>
            Add skill
          </button>
        </div>

        {draftSkills.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
            {draftSkills.map((skill) => (
              <button
                key={skill}
                type="button"
                onClick={() => void removeSkill(skill)}
                style={{
                  border: '1px solid #cbd5e1',
                  background: '#fff',
                  color: '#0f172a',
                  borderRadius: 999,
                  padding: '9px 14px',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {skill} ×
              </button>
            ))}
          </div>
        ) : (
          <div style={{ marginBottom: 24, fontSize: 13, color: '#94a3b8' }}>
            No skills added yet. Start by adding the strengths you want shown on your profile.
          </div>
        )}

        <div style={{ marginBottom: 14, fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Suggested skills
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
          {availableSuggestions.map((skill) => (
            <button
              key={skill}
              type="button"
              onClick={() => void addSkill(skill)}
              style={{
                border: '1px dashed #93c5fd',
                background: '#eff6ff',
                color: '#1d4ed8',
                borderRadius: 999,
                padding: '8px 14px',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              + {skill}
            </button>
          ))}
        </div>

        {message && <div style={{ marginBottom: 14, color: '#15803d', fontSize: 13, fontWeight: 600 }}>{message}</div>}
        {error && <div role="alert" style={{ marginBottom: 14, color: '#dc2626', fontSize: 13, fontWeight: 600 }}>{error}</div>}

        <button type="button" className="cp-btn-primary" style={{ width: 'auto', padding: '0 24px' }} onClick={handleSave} disabled={saving}>
          {saving ? <><AppLoaderWheel compact /> { 'Saving...' }</> : 'Save skills'}
        </button>
      </div>
    </div>
  );
}

void SkillsPage;

function ContractPage({ profile, readOnly }: { profile: ContractorProfile; readOnly: boolean }) {
  const [contract, setContract] = useState<ContractorContract | null>(null);
  const [loading, setLoading] = useState(!readOnly);

  useEffect(() => {
    if (readOnly) {
      setLoading(false);
      return;
    }

    getMyContract()
      .then((data) => {
        setContract(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [readOnly]);

  return (
    <div className="cd-page">
      <div className="cd-page-title">My Contract</div>
      <div className="cd-page-sub">Review the current status of your agreement with {profile.companyName}</div>

      {readOnly ? (
        <div className="cd-card" style={{ padding: 32, color: '#64748b' }}>
          Contract preview is not available in self-signup mode yet.
        </div>
      ) : loading ? (
        <div className="cd-card" style={{ padding: 32, color: '#64748b' }}><AppLoader variant="compact" label="Loading contract" /></div>
      ) : !contract ? (
        <div className="cd-card" style={{ padding: 32, color: '#64748b' }}>Contract not found.</div>
      ) : (
        <div className="cd-card" style={{ padding: '24px 28px' }}>
          <DetailRow label="Role" value={contract.roleTitle} />
          <DetailRow label="Company" value={contract.companyName} />
          <DetailRow label="Pay rate" value={`${contract.payCurrency} ${contract.payRate?.toLocaleString()} / ${contract.payFrequency}`} />
          <DetailRow
            label="Status"
            value={
              contract.status === 'worker_signed'
                ? 'Pending company signature'
                : contract.status === 'company_signed'
                ? 'Pending your signature'
                : contract.status === 'active'
                ? 'Active'
                : contract.status === 'rejected'
                ? 'Rejected'
                : contract.status.replace(/_/g, ' ')
            }
          />
          <DetailRow label="Worker signature" value={contract.workerSigned ? 'Signed' : 'Pending'} />
          <DetailRow label="Company signature" value={contract.companySigned ? 'Signed' : 'Pending'} />
        </div>
      )}
    </div>
  );
}

function ProfilePage({ profile, readOnly, onSaveSkills, onSaveSection }: {
  profile: ContractorProfile;
  readOnly: boolean;
  onSaveSkills: (skills: string[]) => Promise<void>;
  onSaveSection: (data: Partial<ContractorProfile>) => Promise<void>;
}) {
  const fullName = `${profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim() || 'Not added yet';
  const domainValue =
    profile.marketplaceTitle?.trim() && profile.marketplaceTitle.trim() !== DEFAULT_MARKETPLACE_TITLE
      ? profile.marketplaceTitle.trim()
      : 'Not added yet';
  const initials = `${profile.firstName[0] ?? ''}${profile.lastName[0] ?? ''}`.toUpperCase();
  const locationValue =
    profile.city?.trim() && profile.country?.trim() && profile.country.trim().toLowerCase() !== 'unknown'
      ? `${profile.city.trim()}, ${profile.country.trim()}`
      : profile.country?.trim() && profile.country.trim().toLowerCase() !== 'unknown'
      ? profile.country.trim()
      : 'Not added yet';
  const summaryValue =
    profile.marketplaceBio?.trim() && !DEFAULT_MARKETPLACE_SUMMARIES.has(profile.marketplaceBio.trim())
      ? profile.marketplaceBio.trim()
      : 'No profile summary added yet.';
  const heroSkills = Array.isArray(profile.skills) ? profile.skills.slice(0, 2) : [];
  const extraSkillCount = Math.max(Array.isArray(profile.skills) ? profile.skills.length - heroSkills.length : 0, 0);
  const hasDomainValue = domainValue !== 'Not added yet';
  const hasLocationValue = locationValue !== 'Not added yet';
  const heroSkillsLabel = [
    ...heroSkills,
    extraSkillCount > 0 ? `+${extraSkillCount} more` : null,
  ].filter(Boolean).join('  •  ');

    return (
      <div className="cd-page cd-profile-page">
        <div className="cd-page-title">My Profile</div>
        <div className="cd-page-sub">
          {readOnly
            ? 'Your contractor profile and account settings'
            : 'Manage your professional profile and documents.'}
        </div>
        <div className="cd-profile-shell">

          {profile.bannerImageUrl ? (
            <div
              className="cd-profile-banner"
              style={{ backgroundImage: imageBackground(profile.bannerImageUrl) }}
            />
          ) : null}

          <div className="cd-profile-hero">
            <div className="cd-profile-hero-copy">
              <div className="cd-profile-hero-name">{fullName}</div>
              <div className="cd-profile-hero-meta">
                {hasDomainValue && <span>{domainValue}</span>}
                {hasDomainValue && hasLocationValue && <span className="cd-profile-dot" />}
                {hasLocationValue && <span>{locationValue}</span>}
              </div>
              <div className="cd-profile-badges">
                {heroSkillsLabel && <span className="cd-profile-badge">{heroSkillsLabel}</span>}
              </div>
            </div>

            <div className="cd-profile-hero-media">
              {profile.profilePhotoUrl ? (
                <img
                  className="cd-profile-avatar-image"
                  src={resolveImageUrl(profile.profilePhotoUrl)}
                  alt={fullName || 'Profile photo'}
                />
              ) : (
                <div className="cd-profile-avatar-fallback">{initials}</div>
              )}
            </div>
          </div>

          <TalentProfileSections
            profile={profile}
            readOnly={Boolean(readOnly)}
            onSaveSection={onSaveSection}
            onSaveSkills={onSaveSkills}
            summary={summaryValue}
          />
        </div>
      </div>
    );
}

export default function ContractorDashboard({
  previewProfile = null,
  onLogoutOverride,
  initialPage = 'dashboard',
  flashMessage = '',
}: ContractorDashboardProps) {
  const [page, setPage] = useState<ContractorPage>(() => getContractorPageFromQuery(initialPage));
  const [profile, setProfile] = useState<ContractorProfile | null>(null);
  const [, setInvoices] = useState<ContractorInvoice[]>([]);
  const [notifications, setNotifications] = useState<ContractorNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [bannerMessage, setBannerMessage] = useState(flashMessage);
  const isPreviewMode = Boolean(previewProfile);

  useEffect(() => {
    setPage(getContractorPageFromQuery(initialPage));
  }, [initialPage]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('tab', page);
    if(page!=='work-updates')params.delete('task');
    const nextQuery = params.toString();
    const nextUrl = nextQuery ? `/talent/dashboard?${nextQuery}` : '/talent/dashboard';
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, [page]);

  useEffect(() => {
    setBannerMessage(flashMessage);
  }, [flashMessage]);

  useEffect(() => {
    if (!bannerMessage) {
      return;
    }

    const timer = window.setTimeout(() => {
      setBannerMessage('');
    }, 10_000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [bannerMessage]);

  useEffect(() => {
    if (previewProfile) {
      setProfile(normalizeContractorProfile(previewProfile));
      setInvoices([]);
      setNotifications([]);
      setLoadError('');
      setLoading(false);
      return;
    }

    let isMounted = true;

    const handleSessionExpired = () => {
      contractorTokenStore.clear();
      window.location.href = '/talent/login';
    };

    window.addEventListener('dechub:contractor-session-expired', handleSessionExpired);

    (async () => {
      try {
        const [profileResult, invoicesResult, notificationsResult] = await Promise.allSettled([
          getContractorProfile(),
          getMyInvoices(),
          getContractorNotifications(),
        ]);

        if (!isMounted) {
          return;
        }

        if (profileResult.status === 'rejected') {
          const message = profileResult.reason instanceof Error
            ? profileResult.reason.message
            : 'Failed to load your dashboard. Please log in again.';

          if (message.toLowerCase().includes('session expired')) {
            handleSessionExpired();
            return;
          }

          setLoadError(message);
          setLoading(false);
          return;
        }

        setProfile(normalizeContractorProfile(profileResult.value));
        setLoadError('');

        if (invoicesResult.status === 'fulfilled') {
          setInvoices(Array.isArray(invoicesResult.value) ? invoicesResult.value : []);
        } else {
          setInvoices([]);
        }

        if (notificationsResult.status === 'fulfilled') {
          setNotifications(Array.isArray(notificationsResult.value) ? notificationsResult.value : []);
        } else {
          setNotifications([]);
        }

        setLoading(false);
      } catch (error) {
        if (!isMounted) {
          return;
        }

        const message = error instanceof Error
          ? error.message
          : 'Failed to load your dashboard. Please log in again.';

        if (message.toLowerCase().includes('session expired')) {
          handleSessionExpired();
          return;
        }

        setLoadError(message);
        setLoading(false);
      }
    })();

    return () => {
      isMounted = false;
      window.removeEventListener('dechub:contractor-session-expired', handleSessionExpired);
    };
  }, [previewProfile]);

  useEffect(() => {
    if (isPreviewMode) return;
    let active = true;
    const refresh = () => { void Promise.allSettled([getContractorNotifications(), getMyInvoices()]).then(([alerts,invoices]) => { if (!active) return; if(alerts.status==='fulfilled')setNotifications(alerts.value);if(invoices.status==='fulfilled')setInvoices(invoices.value); }); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [isPreviewMode]);

  const notificationReads=useRef(new Set<string>());
  useEffect(()=>{notificationReads.current.clear();},[profile?.email]);
  useEffect(()=>{if(isPreviewMode)return;const pending=notificationReads.current;return observeVisibleUpdates(element=>{const resource=element.dataset.updateResource,noticeId=element.dataset.updateNotice;const rows=notifications.filter(n=>!n.readAt&&!pending.has(n._id)&&(noticeId===n._id||!!resource&&updateResource(n.actionUrl||'')===resource&&new URL(n.actionUrl||'',location.origin).searchParams.get('tab')===page));for(const n of rows){pending.add(n._id);void markContractorNotificationRead(n._id).then(()=>setNotifications(items=>items.map(item=>item._id===n._id?{...item,readAt:new Date().toISOString()}:item))).catch(()=>{}).finally(()=>pending.delete(n._id));}});},[notifications,page,isPreviewMode]);
  const handleLogout = () => {
    if (onLogoutOverride) {
      onLogoutOverride();
      return;
    }
    contractorTokenStore.clear();
    window.location.href = '/';
  };

  useEffect(() => {
    if (isPreviewMode || page !== 'dashboard') return;
    let active = true;
    void getContractorProfile().then(data => {
      if (active) setProfile(normalizeContractorProfile(data));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [page, isPreviewMode]);

  const handleSaveProfileSection = async (payload: Partial<ContractorProfile>) => {
    const { data } = await contractorApi.patch('/me/profile', payload);
    setProfile(current => current ? normalizeContractorProfile({ ...current, ...data.data }) : current);
  };
  if (loading) {
    return <AppLoader label="Loading your dashboard" />;
  }

  if (!profile) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: '#f8fafc', padding: 24 }}>
        <div style={{ maxWidth: 420, width: '100%', background: '#ffffff', border: '1px solid #fecaca', borderRadius: 20, padding: 24, boxShadow: '0 20px 45px rgba(15, 23, 42, 0.08)' }}>
          <h2 style={{ margin: '0 0 12px', color: '#0f172a', fontSize: 24, fontWeight: 800 }}>Unable to load dashboard</h2>
          <p style={{ margin: '0 0 20px', color: '#475569', lineHeight: 1.7 }}>
            {loadError || 'We could not finish loading your contractor dashboard. Please log in again and retry.'}
          </p>
          <button
            type="button"
            className="cp-btn-primary"
            onClick={() => {
              contractorTokenStore.clear();
              window.location.href = '/talent/login';
            }}
          >
            Go to login
          </button>
        </div>
      </div>
    );
  }

  const initials = `${profile.firstName[0] ?? ''}${profile.lastName[0] ?? ''}`.toUpperCase();
  const unreadNotificationCount = notifications.filter((item) => !item.readAt).length;
  const nav: { id: ContractorPage; label: string }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'projects', label: 'Projects' },
    { id: 'work-updates', label: 'Work Updates' },

    { id: 'contract', label: 'Contracts' },
    { id: 'equipment', label: 'My Equipment' },
    { id: 'profile', label: 'Profile' },
    { id: 'notifications', label: unreadNotificationCount > 0 ? `Notifications (${unreadNotificationCount})` : 'Notifications' },
  ];

  return (
    <div className="cd-shell"><DashboardHelp audience="contractor"/>
      <header className="cd-topbar">
        <a className="cd-logo" href="https://dechub.ai/" aria-label="Bridge homepage"><BridgeLogo className="cd-bridge-logo" /></a>

        <nav className="cd-nav">
          {nav.map((item) => (
            <button
              key={item.id}
              className={`cd-nav-item ${page === item.id ? 'active' : ''}`}
              onClick={() => setPage(item.id)}
            >
              {item.label}{notifications.some(notification=>!notification.readAt&&(item.id==='notifications'||new URL(notification.actionUrl||'',window.location.origin).searchParams.get('tab')===item.id))&&<AttentionDot/>}
            </button>
          ))}
        </nav>

        <div className="cd-user">
          <div>
            <div className="cd-user-name">{profile.firstName} {profile.lastName}</div>
            <div className="cd-user-role">{profile.companyName}</div>
          </div>
          <div className="cd-avatar">{initials}</div>
          <SignOutButton className="contractor-signout-button" onConfirm={handleLogout} />
        </div>
      </header>

      {!isPreviewMode && <ContractorNotificationPopup notifications={notifications} account={profile.email} viewingNotifications={page === 'notifications'} onRead={id=>setNotifications(items=>items.map(item=>item._id===id?{...item,readAt:new Date().toISOString()}:item))} />}
      {page === 'dashboard' && <ContractorProfileReminder profile={profile} readOnly={isPreviewMode} onComplete={() => { setPage('profile'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}
      {bannerMessage ? (
        <div style={{ margin: '18px 28px 0', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', borderRadius: 12, padding: '14px 18px', fontSize: 14, fontWeight: 600 }}>
          {bannerMessage}
        </div>
      ) : null}

      {page === 'dashboard' && (
        <DashboardHome
          notifications={notifications}
          onAvailabilityChange={marketplaceAvailability => handleSaveProfileSection({ marketplaceAvailability })}
          readOnly={isPreviewMode}
          profile={profile}
          onNavigate={setPage}
        />
      )}

      {page === 'equipment' && <main className="cd-page"><EquipmentSection role="contractor" readOnly={isPreviewMode} unreadIds={notifications.filter(n=>!n.readAt&&n.actionUrl?.includes('tab=equipment')).map(n=>new URL(n.actionUrl!,window.location.origin).searchParams.get('request')||'')} onViewed={id=>{notifications.filter(n=>!n.readAt&&n.actionUrl?.includes('request='+id)).forEach(n=>{void markContractorNotificationRead(n._id).then(()=>setNotifications(rows=>rows.map(row=>row._id===n._id?{...row,readAt:new Date().toISOString()}:row)));});}}/></main>}
      {page === 'projects' && <ProjectTasksPage unreadProjectIds={notifications.filter(n=>!n.readAt&&n.actionUrl?.includes('tab=projects')).map(n=>new URL(n.actionUrl!,window.location.origin).searchParams.get('project')||'')} readOnly={isPreviewMode} onNavigate={(tab, projectId, taskId) => { const params = new URLSearchParams(window.location.search); params.set('project', projectId); if(taskId) params.set('task',taskId); else params.delete('task'); params.set('tab', tab); window.history.replaceState({}, '', window.location.pathname + '?' + params.toString()); setPage(tab); }} />}

      {page === 'work-updates' && <WorkUpdatesPage readOnly={isPreviewMode} />}


      {page === 'contract' && <><ProjectTasksPage contracts readOnly={isPreviewMode} onNavigate={(tab, projectId, taskId) => { const params = new URLSearchParams(window.location.search); params.set('project', projectId); if(taskId) params.set('task',taskId); else params.delete('task'); params.set('tab', tab); window.history.replaceState({}, '', window.location.pathname + '?' + params.toString()); setPage(tab); }} /><ContractPage profile={profile} readOnly={isPreviewMode} /></>}

      {page === 'profile' && (
        <ProfilePage
          profile={profile}
          readOnly={isPreviewMode}
          onSaveSkills={async skills => {
            const savedSkills = await updateContractorSkills(skills);
            setProfile(current => current ? { ...current, skills: savedSkills } : current);
            const refreshed = await getContractorProfile().catch(() => null);
            if (refreshed) setProfile(normalizeContractorProfile(refreshed));
          }}
          onSaveSection={handleSaveProfileSection}
        />
      )}


      {page === 'notifications' && (
        <div className="cd-page">
          <div className="cd-page-title">Notifications</div>
          <div className="cd-page-sub">Updates about your contracts and account</div>
          <div className="cd-card" style={{ padding: '8px 0' }}>
            {notifications.length === 0 ? (
              <div style={{ padding: 32, color: '#64748b' }}>You do not have any notifications yet.</div>
            ) : notifications.map((notification) => (
              <button
                key={notification._id}
                data-update-notice={notification._id}
                type="button"
                onClick={async () => {
                  if (!notification.readAt) {
                    await markContractorNotificationRead(notification._id);
                    setNotifications((current) => current.map((item) => (
                      item._id === notification._id ? { ...item, readAt: new Date().toISOString() } : item
                    )));
                  }
                  const destination = talentDashboardLink(notification.actionUrl);
                  if (destination) window.location.assign(destination);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  border: 'none',
                  borderBottom: '1px solid #eef2f7',
                  background: notification.readAt ? '#fff' : '#f8fbff',
                  padding: '18px 24px',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 6 }}>
                  <div style={{ fontWeight: 700, color: '#0f172a' }}>{notification.title}</div>
                  <div style={{ fontSize: 12, color: '#94a3b8' }}>
                    {new Date(notification.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div style={{ fontSize: 14, color: '#475569', lineHeight: 1.6 }}>{notification.message}</div>
              </button>
            ))}
          </div>
        </div>
      )}


    </div>
  );
}
