import TalentAvailabilityBadge from '../components/common/TalentAvailabilityBadge';
import { useEffect, useMemo, useState } from 'react';
import './talent-marketplace.css';
import { getMarketplaceTalent, type MarketplaceTalentProfile } from '../api/marketplace.api';
import type { ApiError } from '../api/client';
import { resolveImageUrl } from '../utils/imageUrl';
import AppLoader from '../components/common/AppLoader';

interface TalentMarketplacePageProps {
  initialQuery: string;
  isAuthenticated: boolean;
  userName: string;
  onOpenProfile: (workerId: string) => void;
  onOpenTalentRequests: () => void;
  onLogout: () => void;
  onNotifications: () => void;
  onLogin: () => void;
  embedded?: boolean;
}

function formatRate(rate: number, currency: string, period = 'hr'): string {
  if (!rate || rate <= 0) return 'Rate on request';
  if (currency === 'USD') return `$${rate}/${period}`;
  return `${currency} ${rate}/${period}`;
}

function formatPackagePrice(price: number, currency: string): string {
  if (!price || price <= 0) return 'Rate on request';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(price);
}

function getMarketplaceCardPrice(profile: MarketplaceTalentProfile): string {
  const packageList = profile.servicePackages ?? [];
  const basicPackage = packageList.find((pkg) => pkg.name.trim().toLowerCase().includes('basic'))
    ?? packageList.find((pkg) => pkg.price > 0)
    ?? packageList[0];

  if (basicPackage?.price && basicPackage.price > 0) {
    return formatPackagePrice(basicPackage.price, profile.currency);
  }

  return profile.monthlyRate == null
    ? formatRate(profile.rate, profile.currency)
    : formatRate(profile.monthlyRate, profile.currency, 'mo');
}

function getMarketplaceCardSkills(skills: string[]) {
  const maxVisibleSkills = 5;
  const visibleSkills = skills.slice(0, maxVisibleSkills);
  const remainingCount = Math.max(0, skills.length - visibleSkills.length);
  return { visibleSkills, remainingCount };
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'BT';
}

function MarketplaceBanner({ imageUrl, name }: { imageUrl?: string; name: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const src = imageUrl ? resolveImageUrl(imageUrl) : '';

  if (!src || imageFailed) {
    return <img className="tmp-card-banner" src="/dechub-assets/marketplace/talent-banner-fallback.svg" alt="Bridge talent profile" />;
  }

  return (
    <img
      className="tmp-card-banner"
      src={src}
      alt={`${name} banner`}
      onError={() => setImageFailed(true)}
    />
  );
}

function MarketplaceAvatar({ imageUrl, name }: { imageUrl?: string; name: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  const src = imageUrl ? resolveImageUrl(imageUrl) : '';

  if (!src || imageFailed) {
    return <div className="tmp-head-avatar-fallback" aria-label={`${name} initials`}>{getInitials(name)}</div>;
  }

  return <img className="tmp-head-avatar" src={src} alt={name} onError={() => setImageFailed(true)} />;
}

export default function TalentMarketplacePage({
  initialQuery,
  isAuthenticated,
  onOpenProfile,
  onOpenTalentRequests,
  embedded = false,
}: TalentMarketplacePageProps) {
  const [query, setQuery] = useState(initialQuery);
  const [availability, setAvailability] = useState('All');
  const [talentPool, setTalentPool] = useState<MarketplaceTalentProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let request = 0;
    function refresh() {
      const id = ++request;
      void getMarketplaceTalent().then(profiles => {
        if (!active || id !== request) return;
        setTalentPool(profiles);
        setError('');
      }).catch((error: ApiError) => {
        if (active && id === request) setError(error.message ?? 'Failed to load marketplace talent.');
      }).finally(() => {
        if (active && id === request) setLoading(false);
      });
    }

    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  const filteredTalent = useMemo(() => {
    return talentPool.filter((talent) => {
      const matchesQuery =
        !query.trim()
        || `${talent.role} ${talent.skills.join(' ')}`
          .toLowerCase()
          .includes(query.toLowerCase());

      const matchesAvailability =
        availability === 'All' || talent.availabilityLabel === availability;

      return matchesQuery && matchesAvailability;
    });
  }, [availability, query, talentPool]);

  const marketplaceFlowItems = [
    {
      title: '1. Discover',
      description: 'Search talent and shortlist relevant profiles inside Marketplace.',
    },
    {
      title: '2. Request',
      description: 'Open and track talent requests with your hiring details.',
    },
    {
      title: '3. Convert',
      description: 'Move approved hires into workers, contracts, and payroll execution.',
    },
  ];

  return (
    <div className="tmp-root">
      <main className="tmp-shell">
        {!embedded ? (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 16,
              marginBottom: 24,
            }}
          >
            <button
              type="button"
              onClick={() => { window.location.href = '/dashboard?tab=marketplace'; }}
              style={{
                border: '1px solid #dbe4f0',
                background: '#fff',
                borderRadius: 999,
                padding: '12px 18px',
                fontSize: 14,
                fontWeight: 700,
                color: '#0f172a',
                cursor: 'pointer',
              }}
            >
              Back to dashboard
            </button>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={onOpenTalentRequests}
                style={{
                  border: '1px solid #dbe4f0',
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
          </div>
        ) : null}

        <section className="tmp-overview-grid">
          <div className="tmp-overview-heading">
            <h1>Source talent faster from one hiring workspace</h1>
            <p>Browse approved contractor and specialist profiles, track requests, and move selected talent into hiring.</p>
          </div>

          <div className="tmp-overview-card tmp-overview-flow">
            <div className="tmp-overview-card-header">
              <span>Recommended flow</span>
            </div>
            <div className="tmp-overview-flow-grid">
              {marketplaceFlowItems.map((item) => (
                <div key={item.title} className="tmp-overview-flow-item">
                  <strong>{item.title}</strong>
                  <span>{item.description}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="tmp-toolbar">
          <input
            type="search"
            placeholder="Search by role, skill, or region"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <select
            value={availability}
            onChange={(e) => setAvailability(e.target.value)}
          >
            <option value="All">All availability</option>
            <option value="Available now">Available now</option>
            <option value="Available this week">Available this week</option>
            <option value="2 weeks notice">2 weeks notice</option>
            <option value="Available next month">Available next month</option>
            <option value="Not available">Not available</option>
          </select>
        </section>

        {loading && <AppLoader label="Loading freelancer marketplace" variant="inline" />}
        {!loading && error && <div className="tmp-state-card tmp-state-card-error">{error}</div>}
        {!loading && !error && filteredTalent.length === 0 && (
          <div className="tmp-state-card">
            No freelancer profiles match your current filters yet.
          </div>
        )}

        {!loading && !error && filteredTalent.length > 0 && (
          <section className="tmp-grid">
            {filteredTalent.map((talent) => (
              <article
                key={talent.id}
                className="tmp-card tmp-card-clickable"
                role="button"
                tabIndex={0}
                onClick={() => onOpenProfile(talent.workerId)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onOpenProfile(talent.workerId);
                  }
                }}
              >
                <div className="tmp-card-media">
                  <MarketplaceBanner imageUrl={talent.bannerImageUrl} name={talent.name} />
                </div>

                <div className="tmp-card-content">
                  <div className="tmp-card-head">
                    <div className="tmp-card-identity">
                      <MarketplaceAvatar imageUrl={talent.profilePhotoUrl} name={talent.name} />

                      <div className="tmp-card-title-group">
                        <h2 title={talent.name}>{talent.name}</h2>
                        <p className="tmp-card-role" title={talent.role}>{talent.role}</p>
                        <p className="tmp-card-location" title={talent.location}>{talent.location}</p>
                      </div>
                    </div>
                  </div>

                  <div className="tmp-badges">
                    {/* <span className="tmp-badge tmp-badge-strong">{formatRate(talent.rate, talent.currency)}</span> */}
                    <TalentAvailabilityBadge label={talent.availabilityLabel} />
                  </div>

                  <p className="tmp-blurb">{talent.blurb}</p>

                  <div className="tmp-skills">
                    {talent.skills.length > 0 ? (() => {
                      const { visibleSkills, remainingCount } = getMarketplaceCardSkills(talent.skills);
                      return (
                        <>
                          {visibleSkills.map((skill) => (
                            <span key={skill}>{skill}</span>
                          ))}
                          {remainingCount > 0 && (
                            <span className="tmp-skill-more">+{remainingCount} more</span>
                          )}
                        </>
                      );
                    })() : <span>No skills added yet</span>}
                  </div>

                  {/* <div className="tmp-actions">
                    <button className="tmp-primary" onClick={(event) => {
                      event.stopPropagation();
                      onOpenProfile(talent.workerId);
                    }}>View profile</button>
                    <button className="tmp-secondary" onClick={(event) => event.stopPropagation()}>Invite to interview</button>
                  </div> */}
                  <div className="tmp-badges">
                    <span className="tmp-badge tmp-badge-strong">From {getMarketplaceCardPrice(talent)}</span>
                    {/* <span className="tmp-badge">{talent.availabilityLabel}</span> */}
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
