import { z } from 'zod';
import { AppError } from './response';

const fieldLabels: Record<string, string> = {
  firstName: 'First name', lastName: 'Last name', phone: 'Contact number', city: 'City', country: 'Country',
  marketplaceTitle: 'Professional title', marketplaceBio: 'Profile summary', yearsOfExperience: 'Years of experience',
  marketplaceAvailability: 'Availability', marketplaceRate: 'Expected hourly rate', marketplaceMonthlyRate: 'Expected monthly rate',
  responseTimeHours: 'Average response time', profilePhotoUrl: 'Profile photo', bannerImageUrl: 'Marketplace banner',
  skills: 'Skills', portfolioProjects: 'Portfolio project', projectLink: 'Live project link', imageUrl: 'Project image',
  title: 'Project title', tags: 'Tag', faqItems: 'FAQ entry', experience: 'Work experience',
  education: 'Education', certifications: 'Certification', issuer: 'Issuing organization', credentialLink: 'Credential link',
  languages: 'Language', preferences: 'Work preferences', location: 'Work arrangement', employment: 'Employment type',
  social: 'Social profiles', linkedin: 'LinkedIn', github: 'GitHub', website: 'Personal website', other: 'Other link',
  servicePackages: 'Service package', profileOverview: 'Public profile overview',
};

export function parseTalentProfile<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const messages = result.error.issues.map(issue => {
    const path: string[] = [];
    for (const part of issue.path) {
      if (typeof part === 'number') {
        if (path.length) path[path.length - 1] += ' ' + (part + 1);
      } else {
        const words = part.replace(/([a-z])([A-Z])/g, '$1 $2');
        path.push(fieldLabels[part] ?? words.charAt(0).toUpperCase() + words.slice(1));
      }
    }
    let message = issue.message;
    if (issue.code === 'too_small' && issue.type === 'string') {
      message = issue.minimum === 1 ? 'This field is required' : 'Enter at least ' + issue.minimum + ' characters';
    } else if (issue.code === 'too_big' && issue.type === 'string') {
      message = 'Use ' + issue.maximum + ' characters or fewer';
    }
    return (path.join(' → ') || 'Talent profile') + ': ' + message;
  });
  throw new AppError(Array.from(new Set(messages)).join('\n'), 422, 'VALIDATION_ERROR');
}
