import type { ContractorProfile } from './types/contractor.types';
import './contractor-profile-reminder.css';

export default function ContractorProfileReminder({ profile, readOnly, onComplete }: {
  profile: ContractorProfile; readOnly: boolean; onComplete: () => void;
}) {
  const needsProfile = !profile.marketplaceProfileComplete;
  const needsDocuments = !profile.kycDocumentsSubmitted;
  const needsReplacement = profile.kycStatus === 'rejected';
  if (readOnly || (!needsProfile && !needsDocuments && !needsReplacement)) return null;

  const missing = [
    ...(needsProfile ? profile.marketplaceMissingFields ?? [] : []),
    ...(needsReplacement ? ['Replacement verification documents']
      : needsDocuments ? ['Verification documents'] : []),
  ];

  return <section className="cd-profile-reminder" aria-label="Profile completion reminder">
    <div>
      <h2>Complete your profile</h2>
      <p>Complete the required profile details to become eligible for the marketplace.</p>
      {missing.length > 0 && <p className="cd-profile-reminder-missing">
        To complete: {missing.join(', ')}.
      </p>}
    </div>
    {needsProfile
      ? <button type="button" onClick={onComplete}>Complete profile</button>
      : needsReplacement
        ? <a href="/talent/dashboard?tab=profile">Open verification</a>
        : <a href="/talent/signup?resume=1">Submit documents</a>}
  </section>;
}
