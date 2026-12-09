import assert from 'node:assert/strict';
import test from 'node:test';
import { base32Decode, base32Encode, hotp, otpauthUri, totp, verifyTotp } from './totp';

const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

test('TOTP : vecteurs RFC 4226 / 6238', () => {
  assert.equal(base32Decode(RFC_SECRET).toString(), '12345678901234567890');
  assert.equal(hotp(RFC_SECRET, 0), '755224');
  assert.equal(hotp(RFC_SECRET, 1), '287082');
  assert.equal(totp(RFC_SECRET, 59_000, 8), '94287082');
  assert.equal(totp(RFC_SECRET, 1_111_111_109_000, 8), '07081804');
});

test('TOTP : fenêtre ±30 s, format, URI', () => {
  const now = 1_800_000_000_000;
  assert.notEqual(verifyTotp(RFC_SECRET, totp(RFC_SECRET, now - 30_000), now), null);
  assert.equal(verifyTotp(RFC_SECRET, totp(RFC_SECRET, now - 120_000), now), null);
  assert.equal(verifyTotp(RFC_SECRET, 'abc', now), null);
  assert.match(otpauthUri('ABC', 'jean@aulia'), /^otpauth:\/\/totp\/Aulia%20Care%3Ajean%40aulia\?secret=ABC/);
});
