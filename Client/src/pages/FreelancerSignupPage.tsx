import { contractorApi } from '../contractor/api/contractor.api';
import BridgeLogo from '../components/common/BridgeLogo';
import AppLoader from '../components/common/AppLoader';
import { useEffect, useMemo, useState } from 'react';
import '../contractor/contractor.css';
import './freelancer-signup.css';
import type { ContractorOnboardingData } from '../contractor/types/contractor.types';
import { INITIAL_ONBOARDING } from '../contractor/types/contractor.types';
import { contractorTokenStore, getContractorProfile, selfSignupContractor, uploadKyc } from '../contractor/api/contractor.api';
import Step3KYC from '../contractor/steps/Step3Kyc';

interface FreelancerSignupPageProps {
  onBack: () => void;
}

function inferOnboardingStepFromProfile(profile: { city?: string; country?: string }): number {
  return profile.city?.trim() && profile.country?.trim() && profile.country.trim().toLowerCase() !== 'unknown' ? 1 : 0;
}

const STEPS = [
  { label: 'Create account', desc: 'Enter your account details' },
  { label: 'Identity check', desc: 'Upload identity documents' },
] as const;

const PHONE_CODES = [
  { value: '+91', label: 'IN +91' },
  { value: '+1', label: 'US +1' },
  { value: '+971', label: 'UAE +971' },
  { value: '+44', label: 'UK +44' },
  { value: '+49', label: 'DE +49' },
  { value: '+33', label: 'FR +33' },
  { value: '+61', label: 'AU +61' },
  { value: '+65', label: 'SG +65' },
] as const;

export default function FreelancerSignupPage({
  onBack,
}: FreelancerSignupPageProps) {
  const [step, setStep] = useState(0);
  const [accountCreated, setAccountCreated] = useState(false);
  const [savedContactNumber, setSavedContactNumber] = useState('');
  const [resumeLoading, setResumeLoading] = useState(true);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [account, setAccount] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phoneCode: '+1',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  const [form, setForm] = useState<ContractorOnboardingData>({
    ...INITIAL_ONBOARDING,
    paymentMethod: 'wise',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const resumeMode = new URLSearchParams(window.location.search).get('resume') === '1';

  const currentMeta = useMemo(() => STEPS[step], [step]);

  useEffect(() => {
    let cancelled = false;

    async function loadExistingContractor() {
      if (!resumeMode) {
        setResumeLoading(false);
        return;
      }
      if (!contractorTokenStore.getAccess()) {
        window.location.replace('/talent/login');
        if (!cancelled) {
          setResumeLoading(false);
        }
        return;
      }

      try {
        const profile = await getContractorProfile();
        if (cancelled) return;

        setAccountCreated(true);
        setSavedContactNumber(profile.phone ?? '');
        setAccount((prev) => ({
          ...prev,
          firstName: profile.firstName ?? prev.firstName,
          lastName: profile.lastName ?? prev.lastName,
          email: profile.email ?? prev.email,
        }));

        setForm((prev) => ({
          ...prev,
          dateOfBirth: profile.dateOfBirth ?? '',
          nationality: profile.nationality ?? '',
          addressLine1: profile.addressLine1 ?? '',
          addressLine2: profile.addressLine2 ?? '',
          city: profile.city ?? '',
          state: profile.state ?? '',
          postalCode: profile.postalCode ?? '',
          country: profile.country ?? '',
          taxId: profile.taxId ?? '',
          idType: profile.idType ?? '',
          idNumber: profile.idNumber ?? '',
          paymentMethod: profile.paymentMethod || 'wise',
          wiseEmail: profile.wiseEmail ?? '',
          bankName: profile.bankName ?? '',
          accountNumber: profile.accountNumber ?? '',
          routingNumber: profile.routingNumber ?? '',
          swiftCode: profile.swiftCode ?? '',
          paypalEmail: profile.paypalEmail ?? '',
        }));

        if (profile.kycDocumentsSubmitted) {
          window.location.replace('/talent/dashboard');
          return;
        }
        setStep(inferOnboardingStepFromProfile(profile));
      } catch (err) {
        if (cancelled) return;
        setAccountError((err as Error).message ?? 'Failed to load your signup progress.');
      } finally {
        if (!cancelled) {
          setResumeLoading(false);
        }
      }
    }

    void loadExistingContractor();

    return () => {
      cancelled = true;
    };
  }, [resumeMode]);

  const updateAccountField = (key: keyof typeof account, value: string) => {
    setAccount((prev) => ({ ...prev, [key]: value }));
    setAccountError('');
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const updateStringField = (key: keyof ContractorOnboardingData, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value as ContractorOnboardingData[typeof key] }));
  };

  const updateFormField = <K extends keyof ContractorOnboardingData>(
    key: K,
    value: ContractorOnboardingData[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const validateAccountStep = () => {
    const nextErrors: Record<string, string> = {};

    if (!account.firstName.trim()) nextErrors.firstName = 'First name is required';
    if (!account.lastName.trim()) nextErrors.lastName = 'Last name is required';
    if (!account.email.trim()) {
      nextErrors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.email.trim())) {
      nextErrors.email = 'Enter a valid email address';
    }
    if (!account.phone.trim()) {
      nextErrors.phone = 'Contact number is required';
    } else if (!/^\d[\d\s()-]{5,18}$/.test(account.phone.trim())) {
      nextErrors.phone = 'Enter a valid contact number';
    }
    if (!account.password.trim()) {
      nextErrors.password = 'Password is required';
    } else if (account.password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters';
    }
    if (!account.confirmPassword.trim()) {
      nextErrors.confirmPassword = 'Please confirm your password';
    } else if (account.password !== account.confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match';
    }

    if (!form.city.trim() || form.city.trim().length > 80) nextErrors.city = 'Enter a city (up to 80 characters)';
    if (!form.country.trim() || form.country.trim().toLowerCase() === 'unknown' || form.country.trim().length > 80) nextErrors.country = 'Enter a country (up to 80 characters)';
    return nextErrors;
  };

  const finishSignup = () => window.location.replace('/talent/dashboard');

  function handleFirstStepContinue() {
    const nextErrors = validateAccountStep();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setStep(1);
  }

  async function verifySignupAccount() {
    const current = await getContractorProfile();
    if (current.email.toLowerCase() !== account.email.trim().toLowerCase()) {
      throw new Error('Your signed-in account changed. Sign in with the email you used for signup.');
    }
  }

  async function submitSignup() {
    if (!form.idFrontFile || !form.selfieFile) throw new Error('Upload your ID and selfie to continue.');
    if (!accountCreated) {
      const nextErrors = validateAccountStep();
      if (Object.keys(nextErrors).length) {
        setErrors(nextErrors);
        setStep(0);
        return Promise.reject(new Error('Review your account details before submitting.'));
      }
      try {
        await selfSignupContractor({
          firstName: account.firstName.trim(),
          lastName: account.lastName.trim(),
          email: account.email.trim().toLowerCase(),
          phone: account.phoneCode + ' ' + account.phone.trim(),
          password: account.password,
          city: form.city.trim(),
          country: form.country.trim(),
        });
      } catch (error) {
        const failure = error as { code?: string; message?: string };
        setAccountError(failure.code === 'TIMEOUT'
          ? 'The server took too long to respond. Try signing in first, since your account may already have been created.'
          : failure.message ?? 'Failed to create your account.');
        setStep(0);
        throw error;
      }
      setAccountCreated(true);
      setSavedContactNumber(account.phoneCode + ' ' + account.phone.trim());
      setAccount(current => ({ ...current, password: '', confirmPassword: '' }));
    }
    if (accountCreated) await verifySignupAccount();
    await uploadKyc(form.idType, form.idNumber, form.idFrontFile, form.idBackFile, form.selfieFile);
  }

  const handleBack = () => {
    if (step === 0) {
      onBack();
      return;
    }
    setStep((prev) => prev - 1);
  };

  async function continueExistingAccount() {
    if (accountLoading) return;
    if (inferOnboardingStepFromProfile(form) === 0) {
      setAccountError('Enter your city and country to continue.');
      return;
    }
    setAccountLoading(true);
    setAccountError('');
    try {
      await verifySignupAccount();
      await contractorApi.patch('/me/profile', { city: form.city.trim(), country: form.country.trim() });
      setStep(1);
    } catch (error) {
      setAccountError((error as Error).message || 'Unable to save your location.');
    } finally { setAccountLoading(false); }
  }

  const locationFields = <div className="cp-row-2">
    {(['city', 'country'] as const).map(key => <div className="cp-field" key={key}>
      <label className="cp-label" htmlFor={'signup-' + key}>{key === 'city' ? 'City' : 'Country'} <span className="cp-req">*</span></label>
      <input className="cp-input" id={'signup-' + key} maxLength={80} autoComplete={key === 'city' ? 'address-level2' : 'country-name'}
        placeholder={key === 'city' ? 'Enter your city' : 'Enter your country'}
        value={form[key].toLowerCase() === 'unknown' ? '' : form[key]} onChange={event => {
          updateStringField(key, event.target.value);
          setErrors(previous => ({ ...previous, [key]: '' }));
          setAccountError('');
        }} />
      {errors[key] && <p className="cp-field-error">{errors[key]}</p>}
    </div>)}
  </div>;

  if (resumeLoading) {
    return <AppLoader label="Loading your signup progress" />;
  }

  return (
    <div className="cp-root bridge-freelancer-signup">
      <div className="cp-onboarding">
        <aside className="cp-left">
          <div className="cp-logo">
            <BridgeLogo className="fsp-bridge-logo" />
          </div>

          <div className="cp-welcome">
            <div className="cp-welcome-tag">Talent signup</div>
            <div className="cp-welcome-company">Create your account</div>
            <div className="cp-welcome-role">
              {resumeMode
                ? 'Upload your identity documents to finish signup.'
                : 'Create your account and upload your identity documents.'}
            </div>

            <div className="cp-progress-steps">
              {STEPS.map((item, index) => {
                const state = index < step ? 'done' : index === step ? 'active' : 'pending';
                return (
                  <div key={item.label} className={`cp-progress-step ${state}`}>
                    <div className={`cp-step-num ${state}`}>{index < step ? '✓' : index + 1}</div>
                    <div className="cp-step-info">
                      <div className={`cp-step-label ${state}`}>{item.label}</div>
                      <div className={`cp-step-desc ${state}`}>{item.desc}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="cp-left-footer">
            Your data is encrypted with AES-256 and stored securely.
            <br />
            © {new Date().getFullYear()} Dechub Pvt. Ltd. · Bengaluru, India
          </div>
        </aside>

        <div className="cp-right">
          {step === 0 && accountCreated && (
            <div className="cp-form-card">
              <div className="cp-form-title">Create account</div>
              <div className="cp-form-sub">Your account has been created.</div>
              {accountError && <div className="cp-error" role="alert">{accountError}</div>}
              <div className="cp-field">
                <label className="cp-label" htmlFor="signup-created-email">Email</label>
                <input className="cp-input" id="signup-created-email" type="email" value={account.email} readOnly />
              </div>
              <div className="cp-row-2">
                <div className="cp-field">
                  <label className="cp-label" htmlFor="signup-created-first-name">First name</label>
                  <input className="cp-input" id="signup-created-first-name" value={account.firstName} readOnly />
                </div>
                <div className="cp-field">
                  <label className="cp-label" htmlFor="signup-created-last-name">Last name</label>
                  <input className="cp-input" id="signup-created-last-name" value={account.lastName} readOnly />
                </div>
              </div>
              <div className="cp-field">
                <label className="cp-label" htmlFor="signup-created-phone">Contact number</label>
                <input className="cp-input" id="signup-created-phone" type="tel" value={savedContactNumber} readOnly />
              </div>
              <div className="cp-field">
                <label className="cp-label" htmlFor="signup-created-password">Password</label>
                <input className="cp-input" id="signup-created-password" type="password"
                  placeholder="••••••••" autoComplete="off" readOnly aria-describedby="signup-created-password-note" />
                <p className="fsp-note" id="signup-created-password-note">Password already set.</p>
              </div>
              {locationFields}
<button type="button" className="cp-btn-primary" disabled={accountLoading} onClick={() => void continueExistingAccount()}>Continue to identity check</button>
            </div>
          )}

          {step === 0 && !accountCreated && (
            <form className="cp-form-card" noValidate onSubmit={event => { event.preventDefault(); if (!accountLoading) void handleFirstStepContinue(); }}>
              <button type="button" className="fsp-back" onClick={handleBack}>
                Back
              </button>

              <div className="cp-form-title">{currentMeta.label}</div>
              <div className="cp-form-sub">{currentMeta.desc}</div>

              {accountError && <div className="cp-error">Warning: {accountError}</div>}

              <div className="cp-row-2">
                <div className="cp-field">
                  <label className="cp-label">First name <span className="cp-req">*</span></label>
                  <input
                    className={`cp-input ${errors.firstName ? 'error' : ''}`}
                    value={account.firstName}
                    onChange={(e) => updateAccountField('firstName', e.target.value)}
                    placeholder="John"
                  />
                  {errors.firstName && <p className="cp-field-error">{errors.firstName}</p>}
                </div>
                <div className="cp-field">
                  <label className="cp-label">Last name <span className="cp-req">*</span></label>
                  <input
                    className={`cp-input ${errors.lastName ? 'error' : ''}`}
                    value={account.lastName}
                    onChange={(e) => updateAccountField('lastName', e.target.value)}
                    placeholder="Smith"
                  />
                  {errors.lastName && <p className="cp-field-error">{errors.lastName}</p>}
                </div>
              </div>

              <div className="cp-field">
                <label className="cp-label">Email <span className="cp-req">*</span></label>
                <input
                  type="email"
                  className={`cp-input ${errors.email ? 'error' : ''}`}
                  value={account.email}
                  onChange={(e) => updateAccountField('email', e.target.value)}
                  placeholder="you@example.com"
                />
                {errors.email && <p className="cp-field-error">{errors.email}</p>}
              </div>

              <div className="cp-field">
                <label className="cp-label" htmlFor="contractor-signup-phone">Contact number <span className="cp-req">*</span></label>
                <div className="fsp-phone-row">
                  <select
                    className="cp-input fsp-phone-code"
                    value={account.phoneCode}
                    onChange={(e) => updateAccountField('phoneCode', e.target.value)}
                    aria-label="Country code"
                  >
                    {PHONE_CODES.map((item) => (
                      <option key={item.value} value={item.value}>{item.label}</option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    id="contractor-signup-phone"
                    inputMode="tel"
                    aria-invalid={Boolean(errors.phone)}
                    aria-describedby={errors.phone ? 'contractor-signup-phone-error' : undefined}
                    className={`cp-input ${errors.phone ? 'error' : ''}`}
                    value={account.phone}
                    onChange={(e) => updateAccountField('phone', e.target.value)}
                    placeholder="Phone number"
                    autoComplete="tel-national"
                  />
                </div>
                {errors.phone && <p id="contractor-signup-phone-error" className="cp-field-error" role="alert">{errors.phone}</p>}
              </div>

              <div className="cp-field">
                <label className="cp-label">Create password <span className="cp-req">*</span></label>
                <input
                  type="password"
                  className={`cp-input ${errors.password ? 'error' : ''}`}
                  value={account.password}
                  onChange={(e) => updateAccountField('password', e.target.value)}
                  placeholder="Minimum 8 characters"
                />
                {errors.password && <p className="cp-field-error">{errors.password}</p>}
              </div>

              <div className="cp-field">
                <label className="cp-label">Confirm password <span className="cp-req">*</span></label>
                <input
                  type="password"
                  className={`cp-input ${errors.confirmPassword ? 'error' : ''}`}
                  value={account.confirmPassword}
                  onChange={(e) => updateAccountField('confirmPassword', e.target.value)}
                  placeholder="Re-enter password"
                />
                {errors.confirmPassword && <p className="cp-field-error">{errors.confirmPassword}</p>}
              </div>

              {locationFields}
              <p className="fsp-note">
                Next, upload your identity documents.
              </p>

              <button type="submit" className="cp-btn-primary" disabled={accountLoading}>
                Continue to identity check
              </button>
              <p className="fsp-signin">Already have an account? <a href="/talent/login">Sign in</a></p>
            </form>
          )}

          {step === 1 && (
            <Step3KYC
              data={form}
              onChange={(key, value) => updateFormField(key, value as ContractorOnboardingData[typeof key])}
              onBack={handleBack}
              onSubmitOverride={submitSignup}
              onNext={finishSignup}
              submitLabel="Submit signup"
            />
          )}


        </div>
      </div>
    </div>
  );
}
