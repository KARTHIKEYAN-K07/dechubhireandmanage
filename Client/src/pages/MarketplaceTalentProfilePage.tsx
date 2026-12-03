import TalentAvailabilityBadge from '../components/common/TalentAvailabilityBadge';
import { useEffect, useMemo, useState } from 'react';
import './marketplace-talent-profile.css';
import {
  getMarketplaceTalentProfile,
  getMarketplaceTalentResume,
  type MarketplaceCheckoutSelection,
  type MarketplaceFaqItem,
  type MarketplaceServicePackage,
  type MarketplaceTalentProfileDetail,
} from '../api/marketplace.api';
import type { ApiError } from '../api/client';
import { resolveImageUrl } from '../utils/imageUrl';
import AppLoader, { AppLoaderWheel } from '../components/common/AppLoader';
import UserMenu from '../components/common/UserMenu';

interface MarketplaceTalentProfilePageProps {
  workerId: string;
  isAuthenticated: boolean;
  userName: string;
  onContinueToConsultation: (selection: MarketplaceCheckoutSelection) => void;
  shortlistClaimContext?: {
    requestId: string;
    token: string;
    workerId: string;
  } | null;
  onContinueFromShortlist?: (claim: { requestId: string; token: string; workerId: string }) => void | Promise<void>;
  onOpenTalentRequests: () => void;
  onBack: () => void;
  onLogout: () => void;
  onNotifications: () => void;
  onLogin: () => void;
  embedded?: boolean;
}

function formatRate(rate: number, currency: string, period = 'hr'): string {
  if (!rate || rate <= 0) return 'Rate on request';
  return currency === 'USD' ? `$${rate}/${period}` : `${currency} ${rate}/${period}`;
}

function formatPackagePrice(price: number, currency: string): string {
  if (!price || price <= 0) return 'Custom quote';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(price);
}

function formatMemberSince(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Recently joined';
  }

  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

function getInitials(profile: MarketplaceTalentProfileDetail): string {
  return profile.name
    .split(' ')
    .map((chunk) => chunk[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function MarketplaceProfileBanner({ imageUrl, name }: { imageUrl?: string; name: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const src = imageUrl ? resolveImageUrl(imageUrl) : '';

  return (
    <div className="mpp-hero-banner">
      <img
        src={!src || imageFailed ? '/dechub-assets/marketplace/talent-banner-fallback.svg' : src}
        alt={!src || imageFailed ? 'Bridge talent profile' : `${name} banner`}
        onError={() => setImageFailed(true)}
      />
    </div>
  );
}

function MarketplaceProfileAvatar({ imageUrl, profile }: { imageUrl?: string; profile: MarketplaceTalentProfileDetail }) {
  const [imageFailed, setImageFailed] = useState(false);
  const src = imageUrl ? resolveImageUrl(imageUrl) : '';

  if (!src || imageFailed) {
    return <>{getInitials(profile)}</>;
  }

  return <img src={src} alt={profile.name} onError={() => setImageFailed(true)} />;
}

function PortfolioImage({ imageUrl, title }: { imageUrl: string; title: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const src = imageUrl ? resolveImageUrl(imageUrl) : '';

  return (
    <img
      src={!src || imageFailed ? '/dechub-assets/marketplace/portfolio-fallback.svg' : src}
      alt={!src || imageFailed ? 'Project preview placeholder' : title}
      onError={() => setImageFailed(true)}
    />
  );
}

function FaqList({ items }: { items: MarketplaceFaqItem[] }) {
  const [openIndex, setOpenIndex] = useState(0);

  if (!items.length) {
    return <div className="mpp-empty-block">This contractor has not added FAQ details yet.</div>;
  }

  return (
    <div className="mpp-faq-list">
      {items.map((item, index) => (
        <div key={`${item.question}-${index}`} className="mpp-faq-item">
          <button
            className="mpp-faq-trigger"
            onClick={() => setOpenIndex((current) => (current === index ? -1 : index))}
          >
            <span>{item.question}</span>
            <span>{openIndex === index ? '−' : '+'}</span>
          </button>
          {openIndex === index ? <p className="mpp-faq-answer">{item.answer}</p> : null}
        </div>
      ))}
    </div>
  );
}

const socialLabels = {
  linkedin: 'LinkedIn', github: 'GitHub', behance: 'Behance', dribbble: 'Dribbble',
  website: 'Personal website', other: 'Other link',
};

function WebLink({ url, label }: { url?: string; label: string }) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return <a href={url} target="_blank" rel="noreferrer">{label}</a>;
}

function ClientTalentProfile({ profile }: { profile: MarketplaceTalentProfileDetail }) {
  const [resumeUrl, setResumeUrl] = useState('');
  const [resumeError, setResumeError] = useState('');
  const [loadingResume, setLoadingResume] = useState(false);
  useEffect(() => () => { if (resumeUrl) URL.revokeObjectURL(resumeUrl); }, [resumeUrl]);

  async function openResume() {
    if (resumeUrl) { setResumeUrl(''); return; }
    setLoadingResume(true);
    setResumeError('');
    try {
      const pdf = await getMarketplaceTalentResume(profile.workerId);
      setResumeUrl(URL.createObjectURL(pdf));
    } catch { setResumeError('Could not open this résumé. Please try again.'); }
    finally { setLoadingResume(false); }
  }

  const socialLinks = Object.entries(socialLabels).flatMap(([key, label]) => {
    const url = profile.social?.[key];
    return url && /^https?:\/\//i.test(url) ? [{ url, label }] : [];
  });

  return <div className="mpp-client-profile">
    <section className="mpp-hero-card">
      <MarketplaceProfileBanner imageUrl={profile.bannerImageUrl} name={profile.name} />
      <div className="mpp-hero-head">
        <div className="mpp-avatar"><MarketplaceProfileAvatar imageUrl={profile.profilePhotoUrl} profile={profile} /></div>
        <div><h1>{profile.name}</h1><p className="mpp-client-title">{profile.role}</p>
          <p className="mpp-client-meta">{profile.location}{profile.yearsOfExperience != null && <> · {profile.yearsOfExperience} {profile.yearsOfExperience === 1 ? 'year' : 'years'} of experience</>}</p>
          <TalentAvailabilityBadge label={profile.availabilityLabel} />
        </div>
      </div>
    </section>

    <section className="mpp-section-card"><h2>About</h2><p>{profile.blurb}</p></section>

    <div className="mpp-client-grid">
      <section className="mpp-section-card">
        <h2>Personal details</h2>
        <dl className="mpp-client-details">
          <div><dt>Full name</dt><dd>{profile.name}</dd></div>
          <div><dt>City</dt><dd>{profile.city || 'Not provided'}</dd></div>
          <div><dt>Country</dt><dd>{profile.country || 'Not provided'}</dd></div>
        </dl>
      </section>
      <section className="mpp-section-card">
        <h2>Skills &amp; expertise</h2>
        <div className="mpp-skill-cloud">{profile.skills.map(skill => <span key={skill}>{skill}</span>)}</div>
      </section>
    </div>

    {!!profile.experience?.length && <section className="mpp-section-card">
      <h2>Work experience</h2>
      {profile.experience?.map((entry, index) => <article className="mpp-client-entry" key={index}>
        <h3>{entry.designation}</h3><p className="mpp-client-meta">{[entry.company, entry.duration].filter(Boolean).join(' · ')}</p>
        {entry.responsibilities && <p><strong>Responsibilities</strong><br />{entry.responsibilities}</p>}
        {entry.achievements && <p><strong>Achievements</strong><br />{entry.achievements}</p>}
      </article>)}
    </section>}
    <div className="mpp-client-grid">
      <section className="mpp-section-card">
        <h2>Education</h2>
        {profile.education?.map((entry, index) => <article className="mpp-client-entry" key={index}>
          <h3>{entry.degree}</h3><p>{[entry.institution, entry.specialization, entry.graduationYear].filter(Boolean).join(' · ')}</p>
        </article>)}
      </section>
      <section className="mpp-section-card">
        <h2>Languages</h2>
        <dl className="mpp-client-details">{profile.languageDetails?.map((entry, index) =>
          <div key={index}><dt>{entry.language}</dt><dd>{entry.proficiency}</dd></div>)}</dl>
      </section>
    </div>

    {!!profile.certifications?.length && <section className="mpp-section-card">
      <h2>Certifications</h2>
      {profile.certifications.map((entry, index) => <article className="mpp-client-entry" key={index}>
        <h3>{entry.name}</h3><p>{entry.issuer}{entry.expiryDate && <> · Expires {entry.expiryDate}</>}</p>
        <WebLink url={entry.credentialLink} label="View credential" />
      </article>)}
    </section>}

    <section className="mpp-section-card">
      <h2>Projects</h2>
      <div className="mpp-portfolio-list">{profile.portfolioProjects.map((project, index) => <article className="mpp-portfolio-card" key={index}>
        <PortfolioImage imageUrl={project.imageUrl} title={project.title} />
        <div><h3>{project.title}</h3><p>{project.description}</p><WebLink url={project.projectLink} label="View project" />
          <div className="mpp-portfolio-tags">{project.tags.map(tag => <span key={tag}>{tag}</span>)}</div>
        </div>
      </article>)}</div>
    </section>

    {!!socialLinks.length && <section className="mpp-section-card">
      <h2>Social profiles</h2>
      <div className="mpp-client-links">{socialLinks.map(link => <WebLink key={link.label} {...link} />)}</div>
    </section>}

    {profile.resumeName && <section className="mpp-section-card">
      <h2>Résumé</h2>
      <div className="mpp-client-links">
        <span>{profile.resumeName}</span>
        <button type="button" className="mpp-back" disabled={loadingResume} onClick={() => void openResume()}>
          {loadingResume ? <><AppLoaderWheel compact /> { 'Loading…' }</> : resumeUrl ? 'Close preview' : 'Preview résumé'}
        </button>
        {resumeUrl && <a href={resumeUrl} download={profile.resumeName}>Download PDF</a>}
      </div>
      {resumeError && <p role="alert">{resumeError}</p>}
      {resumeUrl && <iframe title={profile.name + ' résumé'} src={resumeUrl} />}
    </section>}
  </div>;
}

export default function MarketplaceTalentProfilePage({
  workerId,
  isAuthenticated,
  userName,
  onContinueToConsultation,
  shortlistClaimContext,
  onContinueFromShortlist,
  onOpenTalentRequests,
  onBack,
  onLogout,
  onNotifications,
  onLogin,
  embedded = false,
}: MarketplaceTalentProfilePageProps) {
  const [profile, setProfile] = useState<MarketplaceTalentProfileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPackageIndex, setSelectedPackageIndex] = useState(0);

  useEffect(() => {
    if (!workerId) {
      setError('Profile not found.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    let active = true;
    getMarketplaceTalentProfile(workerId, embedded)
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        const apiError = err as ApiError;
        setError(apiError.message ?? 'Failed to load contractor profile.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [workerId, embedded]);

  const compareRows = useMemo(() => {
    if (embedded || !profile?.servicePackages.length) return [];

    const allFeatures = Array.from(
      new Set(profile.servicePackages.flatMap((pkg) => pkg.features)),
    );

    return allFeatures.map((feature) => ({
      feature,
      values: profile.servicePackages.map((pkg) => pkg.features.includes(feature)),
    }));
  }, [embedded, profile]);

  const buildCheckoutSelection = (pkg: MarketplaceServicePackage): MarketplaceCheckoutSelection | null => {
    if (!profile) return null;

    return {
      workerId,
      workerName: profile.name,
      workerRole: profile.role,
      workerAvatarUrl: profile.profilePhotoUrl,
      currency: profile.currency,
      package: pkg,
    };
  };

  return (
    <div className="mpp-root">
      {!embedded ? <header className="mpp-topbar">
        <button className="mpp-back" onClick={onBack}>← Back to marketplace</button>
        {isAuthenticated ? (
          <button
            type="button"
            onClick={onOpenTalentRequests}
            style={{
              border: '1px solid rgba(148, 163, 184, 0.35)',
              background: '#fff',
              borderRadius: 999,
              padding: '10px 16px',
              fontSize: 14,
              fontWeight: 700,
              color: '#0f172a',
              cursor: 'pointer',
            }}
          >
            Talent Requests
          </button>
        ) : null}
        <div className="mpp-user">
          {isAuthenticated ? (
            <UserMenu userName={userName} onLogout={onLogout} onNotifications={onNotifications} />
          ) : (
            <>
              <span>Guest company</span>
              <button type="button" className="mpp-login-button" onClick={onLogin}>
                Login
              </button>
            </>
          )}
        </div>
      </header> : null}

      <main className="mpp-shell">
        {embedded ? (
          <div
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'flex-start',
              marginBottom: 20,
            }}
          >
            <button
              type="button"
              className="mpp-back"
              onClick={onBack}
              style={{
                background: '#fff',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                borderRadius: 999,
                padding: '10px 16px',
                fontSize: 14,
                fontWeight: 700,
                color: '#0f172a',
                cursor: 'pointer',
                boxShadow: '0 10px 30px rgba(15, 23, 42, 0.06)',
              }}
            >
              ← Back to Talent Marketplace
            </button>
          </div>
        ) : null}
        {loading ? <AppLoader label="Loading contractor profile" /> : null}
        {!loading && error ? <div className="mpp-state-card mpp-state-card-error">{error}</div> : null}

        {!loading && !error && profile ? (embedded ? <ClientTalentProfile key={profile.workerId} profile={profile} /> : (
          <div className="mpp-layout">
            <section className="mpp-main">
              <div className="mpp-hero-card">
                <MarketplaceProfileBanner imageUrl={profile.bannerImageUrl} name={profile.name} />
                <div className="mpp-hero-head">
                  <div className="mpp-avatar">
                    <MarketplaceProfileAvatar imageUrl={profile.profilePhotoUrl} profile={profile} />
                  </div>
                  <div>
                    {/* <div className="mpp-title">{profile.role}</div> */}
                    <h1>{profile.name}</h1>
                  </div>
                </div>
                <p className="mpp-hero-summary">{profile.blurb}</p>
              </div>

              <section className="mpp-section-card">
                <h2>About this profile</h2>
                <p>{profile.profileOverview || profile.blurb}</p>
              </section>

              <section className="mpp-section-card">
                <h2>Get to know {profile.name.split(' ')[0] ?? 'this contractor'}</h2>
                <div className="mpp-facts-grid">
                  <div>
                    <span>From</span>
                    <strong>{profile.country || 'Not added yet'}</strong>
                  </div>
                  <div>
                    <span>Member since</span>
                    <strong>{formatMemberSince(profile.memberSince)}</strong>
                  </div>
                  <div>
                    <span>Avg. response time</span>
                    <strong>{profile.responseTimeHours} hours</strong>
                  </div>
                  <div>
                    <span>Languages</span>
                    <strong>{profile.languages.length ? profile.languages.join(', ') : 'Not added yet'}</strong>
                  </div>
                </div>

                <div className="mpp-skill-panel">
                  <span className="mpp-skill-panel-label">Skills</span>
                  <div className="mpp-skill-cloud mpp-skill-cloud-know">
                    {profile.skills.length > 0 ? profile.skills.map((skill) => (
                      <span key={skill}>{skill}</span>
                    )) : <span>No skills added yet</span>}
                  </div>
                </div>
              </section>

              <section className="mpp-section-card">
                <h2>My Portfolio</h2>
                {profile.portfolioProjects.length ? (
                  <div className="mpp-portfolio-list">
                    {profile.portfolioProjects.map((project) => (
                      <article key={`${project.title}-${project.imageUrl}`} className="mpp-portfolio-card">
                        <PortfolioImage imageUrl={project.imageUrl} title={project.title} />
                        <div>
                          <h3>{project.title}</h3>
                          <p>{project.description}</p>
                          <div className="mpp-portfolio-tags">
                            {project.tags.map((tag) => <span key={`${project.title}-${tag}`}>{tag}</span>)}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="mpp-empty-block">Portfolio projects have not been added yet.</div>
                )}
              </section>

              {!embedded && <section className="mpp-section-card">
                <h2>Compare packages</h2>
                <div className="mpp-compare-table">
                  <div className="mpp-compare-header">
                    <div className="mpp-compare-package-text">Package</div>
                    {profile.servicePackages.map((pkg) => (
                      <div key={`${pkg.name}-header`}>
                        <strong>{formatPackagePrice(pkg.price, profile.currency)}</strong>
                        <span>{pkg.name}</span>
                      </div>
                    ))}
                  </div>
                  {compareRows.map((row) => (
                    <div key={row.feature} className="mpp-compare-row">
                      <span>{row.feature}</span>
                      {row.values.map((enabled, index) => (
                        <strong key={`${row.feature}-${profile.servicePackages[index].name}`}>{enabled ? '✓' : '—'}</strong>
                      ))}
                    </div>
                  ))}
                </div>
              </section>}

              <section className="mpp-section-card">
                <h2>FAQ</h2>
                <FaqList items={profile.faqItems} />
              </section>
            </section>

            <aside className="mpp-sidebar">
              <div className="mpp-sticky">
                {!embedded && <div className="mpp-sidebar-card">
                  <div className="mpp-package-card mpp-package-card-tabbed">
                    <div className="mpp-package-tabs" role="tablist">
                      {profile.servicePackages.map((pkg, index) => (
                        <button
                          key={pkg.name}
                          type="button"
                          role="tab"
                          aria-selected={selectedPackageIndex === index}
                          className={`mpp-package-tab ${selectedPackageIndex === index ? 'active' : ''}`}
                          onClick={() => setSelectedPackageIndex(index)}
                        >
                          {pkg.name}
                        </button>
                      ))}
                    </div>
                    {profile.servicePackages[selectedPackageIndex] ? (
                      <div className="mpp-package-body">
                        <div className="mpp-package-tier">{profile.servicePackages[selectedPackageIndex].name}</div>
                        <div className="mpp-package-price">
                          {formatPackagePrice(profile.servicePackages[selectedPackageIndex].price, profile.currency)}
                        </div>
                        <p className="mpp-package-description">
                          {profile.servicePackages[selectedPackageIndex].description}
                        </p>
                        <div className="mpp-package-meta">
                          <span>{profile.servicePackages[selectedPackageIndex].deliveryDays} day delivery</span>
                          <span>{profile.servicePackages[selectedPackageIndex].revisions} revisions</span>
                        </div>
                        <div className="mpp-package-feature-list">
                          {profile.servicePackages[selectedPackageIndex].features.map((feature) => (
                            <span key={`${profile.servicePackages[selectedPackageIndex].name}-${feature}`}>
                              <span className="mpp-feature-check">✓</span>
                              {feature}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="mpp-primary-action"
                          onClick={async () => {
                            if (shortlistClaimContext && onContinueFromShortlist) {
                              await onContinueFromShortlist({
                                ...shortlistClaimContext,
                                workerId,
                              });
                              return;
                            }

                            if (!isAuthenticated) {
                              onLogin();
                              return;
                            }

                            const selection = buildCheckoutSelection(profile.servicePackages[selectedPackageIndex]);
                            if (selection) onContinueToConsultation(selection);
                          }}
                        >
                          Continue
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>}

                <div className="mpp-sidebar-card">
                  <div className="mpp-contact-card">
                    <button type="button" className="mpp-secondary-action mpp-contact-action">
                      Contact me
                    </button>
                  </div>
                </div>

                {!embedded && <div className="mpp-sidebar-card">
                  <div className="mpp-hiring-title">Need flexibility when hiring?</div>
                  <p>{profile.monthlyRate == null ? 'Hire by the hour for long-term work with weekly payment visibility.' : 'Discuss a monthly rate for ongoing work.'}</p>
                  <div className="mpp-hourly-rate">{formatRate(profile.monthlyRate ?? profile.rate, profile.currency, profile.monthlyRate == null ? 'hr' : 'mo')}</div>
                  <button className="mpp-secondary-action">{profile.monthlyRate == null ? 'Request hourly offer' : 'Request monthly offer'}</button>
                </div>}
              </div>
            </aside>
          </div>
        )) : null}
      </main>
    </div>
  );
}
