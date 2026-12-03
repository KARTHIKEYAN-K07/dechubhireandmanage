import type { ContractorProfile } from './types/contractor.types';
import './contractor-profile-reminder.css';

export default function ContractorProfileReminder({ profile, readOnly, onComplete }: { profile: ContractorProfile; readOnly: boolean; onComplete: () => void }) {
  if (readOnly || profile.marketplaceEligible) return null;

  if (!profile.marketplaceProfileComplete) {
    return <section className="cd-profile-reminder" aria-label="Profile completion reminder">
      <div>
        <h2>Complete your profile</h2>
        <p>Complete your public profile to become eligible for the marketplace.</p>
        {Boolean(profile.marketplaceMissingFields?.length) && <p className="cd-profile-reminder-missing">
          To complete: {profile.marketplaceMissingFields!.join(', ')}.
        </p>}
      </div>
      <button type="button" onClick={onComplete}>Complete profile</button>
    </section>;
  }

  if (!profile.kycDocumentsSubmitted) {
    return <section className="cd-profile-reminder" aria-label="Identity verification reminder">
      <div>
        <h2>Complete identity verification</h2>
        <p>Submit your identity documents to become eligible for the marketplace.</p>
      </div>
      <a href="/talent/signup?resume=1">Submit documents</a>
    </section>;
  }

  if (profile.kycStatus === 'rejected') {
    return <section className="cd-profile-reminder" aria-label="Identity verification reminder">
      <div>
        <h2>Replace your verification documents</h2>
        <p>Open Verification in your profile to replace your identity documents.</p>
      </div>
      <a href="/talent/dashboard?tab=profile">Open profile</a>
    </section>;
  }

  return null;
}
