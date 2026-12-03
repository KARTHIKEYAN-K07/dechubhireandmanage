import { TalentResume } from '../models/TalentResume';

interface MarketplaceWorker {
  firstName?: string; lastName?: string; email?: string; phone?: string | null;
  talentProfileDetails?: {
    education?: Array<{ degree: string; institution: string; specialization: string; graduationYear: string }>;
    languages?: Array<{ language: string; proficiency: string }>;
    preferences?: { location: string; employment: string };
  };
  contractorProfile?: {
    yearsOfExperience?: number | null;
    profilePhotoUrl?: string; bannerImageUrl?: string;
    languages?: string[];
    portfolioProjects?: Array<{ title: string; description: string; imageUrl: string; projectLink?: string }>;
    marketplaceTitle?: string; marketplaceBio?: string; marketplaceRate?: number | null;
    marketplaceMonthlyRate?: number | null;
    city?: string; address?: { city?: string; country?: string }; skills?: string[];
  } | null;
  payRate?: number | null; country?: string; status?: string; kycStatus?: string;
  kycData?: { idFrontPath?: string } | null;
}
const defaultBios = new Set([
  'Tell companies about your strongest skills and the kind of freelance work you want.',
  'Experienced freelancer available for contract work.',
  'Self-signup freelancer profile',
]);
export function marketplaceProfileCompletion(worker: MarketplaceWorker, hasResume: boolean) {
  const profile = worker.contractorProfile;
  const title = profile?.marketplaceTitle?.trim() || '';
  const bio = profile?.marketplaceBio?.trim() || '';
  const city = profile?.city?.trim() || profile?.address?.city?.trim();
  const country = profile?.address?.country?.trim() || worker.country?.trim();
  const details = worker.talentProfileDetails;
  const filled = (...values: unknown[]) => values.every(value => typeof value === 'string' && Boolean(value.trim()));
  const checks: [string, boolean][] = [
    ['First and last name, email, and contact number', filled(worker.firstName, worker.lastName, worker.email, worker.phone)],
    ['Years of experience', typeof profile?.yearsOfExperience === 'number' && Number.isFinite(profile.yearsOfExperience)],
    ['Profile photo', filled(profile?.profilePhotoUrl)],
    ['Marketplace banner', filled(profile?.bannerImageUrl)],
    ['Education', Boolean(details?.education?.some(row => filled(row.degree, row.institution, row.specialization, row.graduationYear)))],
    ['Language and proficiency', Boolean(details?.languages?.some(row => filled(row.language, row.proficiency)
      && profile?.languages?.some(language => language.trim().toLowerCase() === row.language.trim().toLowerCase())))],
    ['Portfolio project with a live link', Boolean(profile?.portfolioProjects?.some(row => filled(row.title, row.description, row.projectLink)))],
    ['Work preferences', filled(details?.preferences?.location, details?.preferences?.employment)],
    ['Résumé', hasResume],
    ['Professional title', Boolean(title && title.toLowerCase() !== 'freelancer')],
    ['Professional bio', Boolean(bio && !defaultBios.has(bio))],
    ['City', Boolean(city)], ['Country', Boolean(country && country.toLowerCase() !== 'unknown')],
    ['At least one skill', Boolean(profile?.skills?.some(skill => typeof skill === 'string' && skill.trim()))],
  ];
  return { complete: checks.every(([, ready]) => ready), missingFields: checks.filter(([, ready]) => !ready).map(([name]) => name) };
}
function canAppear(worker: MarketplaceWorker) {
  return Boolean(worker.kycData?.idFrontPath) && worker.kycStatus !== 'rejected'
    && !['invited', 'terminated'].includes(worker.status || '');
}

export async function marketplaceProfileStatus(worker: MarketplaceWorker & { _id: unknown }) {
  const completion = marketplaceProfileCompletion(worker, Boolean(await TalentResume.exists({ _id: worker._id })));
  return {
    marketplaceProfileComplete: completion.complete,
    marketplaceMissingFields: completion.missingFields,
    marketplaceEligible: completion.complete && canAppear(worker),
  };
}

export async function filterMarketplaceEligible<T extends MarketplaceWorker & { _id: unknown }>(workers: T[]): Promise<T[]> {
  const candidates = workers.filter(worker => canAppear(worker) && marketplaceProfileCompletion(worker, true).complete);
  if (!candidates.length) return [];
  const resumes = await TalentResume.find({ _id: { $in: candidates.map(worker => worker._id) } }).select('_id').lean();
  const resumeOwners = new Set(resumes.map(resume => String(resume._id)));
  return candidates.filter(worker => resumeOwners.has(String(worker._id)));
}