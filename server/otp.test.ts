import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOtpChallenge,
  normalizeOtpEmail,
  verifyOtpChallenge,
} from './otp';

test('normalizeOtpEmail validates and normalizes Gmail addresses cleanly', () => {
  assert.equal(normalizeOtpEmail('  DemoUser@Gmail.com '), 'demouser@gmail.com');
  assert.equal(normalizeOtpEmail('not-an-email'), null);
  assert.equal(normalizeOtpEmail(''), null);
});

test('createOtpChallenge and verifyOtpChallenge enforce 6-digit match, expiry, and single use', () => {
  const now = 1_700_000_000_000;
  const challenge = createOtpChallenge('testuser@gmail.com', now, true);
  assert.match(challenge.code, /^\d{6}$/);
  assert.equal(challenge.email, 'testuser@gmail.com');

  // Wrong code must fail
  assert.throws(
    () =>
      verifyOtpChallenge(
        {
          email: 'testuser@gmail.com',
          code: challenge.code === '000000' ? '111111' : '000000',
          challengeToken: challenge.challengeToken,
        },
        now + 1000
      ),
    /hatalı/
  );

  // Expired code must fail
  assert.throws(
    () =>
      verifyOtpChallenge(
        {
          email: 'testuser@gmail.com',
          code: challenge.code,
          challengeToken: challenge.challengeToken,
        },
        now + 11 * 60 * 1000
      ),
    /süresi doldu/
  );

  // Valid code succeeds once
  const verified = verifyOtpChallenge(
    {
      email: 'testuser@gmail.com',
      code: challenge.code,
      challengeToken: challenge.challengeToken,
    },
    now + 5000
  );
  assert.deepEqual(verified, { verified: true, email: 'testuser@gmail.com' });

  // Replay fails
  assert.throws(
    () =>
      verifyOtpChallenge(
        {
          email: 'testuser@gmail.com',
          code: challenge.code,
          challengeToken: challenge.challengeToken,
        },
        now + 6000
      ),
    /önce kullanıldı/
  );
});
