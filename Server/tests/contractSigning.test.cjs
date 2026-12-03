const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readContractSignature, talentTermsSchema } = require('../dist/utils/contractSigning');

const signature = {
  fullName: ' Alex Talent ',
  method: 'drawn',
  image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jwAAAAABJRU5ErkJggg==',
  agreements: [true],
};

test('new contracts require signatures and bind them to the signed version and account', () => {
  assert.throws(() => readContractSignature(undefined, true, 1, '', '2'), { code: 'SIGNATURE_REQUIRED' });
  assert.equal(readContractSignature(undefined, false, 1, '', '0'), undefined);
  const result = readContractSignature(signature, true, 1, 'alex@example.test', '2');
  assert.equal(result.fullName, 'Alex Talent');
  assert.equal(result.email, 'alex@example.test');
  assert.equal(result.version, '2');
  assert.ok(result.signedAt instanceof Date);
});

test('talent signatures require all four agreements and images must match their declared format', () => {
  assert.throws(() => readContractSignature(signature, true, 4, '', '1'), { code: 'SIGNATURE_REQUIRED' });
  const uploaded = { ...signature, method: 'uploaded', agreements: [true, true, true, true] };
  assert.equal(readContractSignature(uploaded, true, 4, '', '1').method, 'uploaded');
  assert.throws(() => readContractSignature({ ...uploaded, image: 'data:image/jpeg;base64,SGVsbG8=' }, true, 4, '', '1'), { code: 'INVALID_SIGNATURE' });
});

test('talent contract dates must be in order', () => {
  const terms = { companyName: 'Example', jobRole: 'Engineer', startDate: '2027-01-10', endDate: '2027-01-01', workLocation: 'remote', timeZone: 'Asia/Kolkata' };
  assert.equal(talentTermsSchema.safeParse(terms).success, false);
  assert.equal(talentTermsSchema.safeParse({ ...terms, endDate: '2027-01-20' }).success, true);
});
