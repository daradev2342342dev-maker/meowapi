import http from 'http';
import { securityService } from '../src/services/securityService.js';
import bcrypt from 'bcryptjs';

const BASE_URL = 'http://localhost:5002';

async function makeRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve({ status: res.statusCode, headers: res.headers, body: json });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: data });
        }
      });
    });

    req.on('error', reject);
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runSecuritySuite() {
  console.log('\n========================================');
  console.log('🔒 EXECUTING FULL SECURITY SYSTEM VERIFICATION SUITE');
  console.log('========================================\n');

  let passed = 0;
  let failed = 0;

  function assert(name, condition, details = '') {
    if (condition) {
      console.log(`  ✅ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${name} - ${details}`);
      failed++;
    }
  }

  // 1. Password Hashing (Argon2 / Bcrypt)
  console.log('--- 1. Authentication & Password Security ---');
  const testPassword = 'SuperSecurePassword2026!';
  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(testPassword, salt);
  const isMatch = await bcrypt.compare(testPassword, hash);
  const isMismatch = await bcrypt.compare('WrongPassword', hash);
  assert('Bcrypt salt generation and password verification', isMatch && !isMismatch);

  // 2. RFC 6238 TOTP Two-Factor Authentication
  console.log('\n--- 2. Two-Factor Authentication (RFC 6238) ---');
  const twoFa = securityService.generate2FASecret('admin@daratopup.com');
  assert('2FA Secret & OTP Auth URL generated', twoFa.secret && twoFa.otpauthUrl.includes('GENZSHOP'));

  // Verify TOTP generation & verification
  const crypto = await import('crypto');
  function generateCurrentTOTP(secret) {
    const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const cleanStr = secret.replace(/=+$/, '').toUpperCase();
    let bits = 0, value = 0;
    const bytes = [];
    for (let i = 0; i < cleanStr.length; i++) {
      const val = BASE32_ALPHABET.indexOf(cleanStr[i]);
      if (val === -1) continue;
      value = (value << 5) | val;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    const secretBytes = Buffer.from(bytes);
    const step = Math.floor(Date.now() / 1000 / 30);
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigInt64BE(BigInt(step));
    const hmac = crypto.createHmac('sha1', secretBytes);
    hmac.update(counterBuffer);
    const digest = hmac.digest();
    const offset = digest[digest.length - 1] & 0xf;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);
    return (binary % 1000000).toString().padStart(6, '0');
  }

  const validToken = generateCurrentTOTP(twoFa.secret);
  const verifyValid = securityService.verifyTOTP(twoFa.secret, validToken);
  const verifyInvalid = securityService.verifyTOTP(twoFa.secret, '000000');
  assert('TOTP token verification with current time-step succeeds', verifyValid);
  assert('Invalid TOTP token is rejected', !verifyInvalid);

  // 3. Brute Force Account Lockout
  console.log('\n--- 3. Brute Force & Account Lockout ---');
  const dummyUser = `test_attacker_${Date.now()}@example.com`;
  const dummyIp = '198.51.100.42';

  for (let i = 1; i <= 5; i++) {
    securityService.recordFailedAttempt(dummyUser, dummyIp);
  }

  const lockoutStatus = securityService.isLocked(dummyUser, dummyIp);
  assert('Account locked after 5 failed attempts', lockoutStatus.locked === true);
  assert('Remaining lockout duration reported', lockoutStatus.remainingSeconds > 0);

  // 4. IP Firewall & Blacklisting
  console.log('\n--- 4. IP Firewall & Access Control ---');
  const blockIpTest = '203.0.113.99';
  securityService.blockIP(blockIpTest, 'Malicious payload injection test', 30);
  const ipCheck = securityService.isLocked('', blockIpTest);
  assert('Target IP blacklisted successfully', ipCheck.locked === true);
  securityService.unblockIP(blockIpTest);
  const ipCheckAfter = securityService.isLocked('', blockIpTest);
  assert('Target IP unblocked successfully', ipCheckAfter.locked === false);

  // 5. Session Revocation & Token Blacklisting
  console.log('\n--- 5. Session Management & Token Revocation ---');
  const sampleToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummyPayload';
  assert('Token initially not revoked', !securityService.isTokenRevoked(sampleToken));
  securityService.revokeToken(sampleToken);
  assert('Token revoked in blacklist', securityService.isTokenRevoked(sampleToken));

  // 6. AES-256-GCM Encrypted Database Backup
  console.log('\n--- 6. Cryptographic Database Backup ---');
  const backup = securityService.createEncryptedBackup('SecurityMasterKey2026!');
  assert('Backup format is AES-256-GCM', backup.format === 'AES-256-GCM');
  assert('Backup contains IV, AuthTag, and Ciphertext', backup.iv && backup.authTag && backup.ciphertext);
  assert('Backup contains valid record count', backup.totalRecords >= 0);

  // 7. HTTP API Verification (Server Running on Port 5002)
  console.log('\n--- 7. Live Server Endpoints & Security Headers ---');

  // Test Helmet Headers
  const healthRes = await makeRequest({
    hostname: 'localhost',
    port: 5002,
    path: '/health',
    method: 'GET'
  });

  assert('Server health endpoint returns 200 OK', healthRes.status === 200);
  assert('Strict-Transport-Security (HSTS) header present', Boolean(healthRes.headers['strict-transport-security']));
  assert('X-Content-Type-Options: nosniff present', healthRes.headers['x-content-type-options'] === 'nosniff');
  assert('Content-Security-Policy (CSP) present', Boolean(healthRes.headers['content-security-policy']));

  // 8. Admin RBAC Protection
  console.log('\n--- 8. Admin RBAC & Route Protection ---');
  const unauthRes = await makeRequest({
    hostname: 'localhost',
    port: 5002,
    path: '/api/admin/security/overview',
    method: 'GET'
  });
  assert('Unauthenticated access to /api/admin/security/overview rejected (401)', unauthRes.status === 401);

  // 9. Path Traversal Rejection
  console.log('\n--- 9. Path Traversal & Upload Security ---');
  const traversalRes = await makeRequest({
    hostname: 'localhost',
    port: 5002,
    path: '/api/upload/..%2f..%2fetc%2fpasswd',
    method: 'DELETE',
    headers: { 'Authorization': 'Bearer sample_invalid_token' }
  });
  assert('Directory traversal pattern blocked or rejected', [400, 401, 403, 404].includes(traversalRes.status));

  // 10. IDOR Prevention
  console.log('\n--- 10. IDOR Validation on Orders ---');
  const idorRes = await makeRequest({
    hostname: 'localhost',
    port: 5002,
    path: '/api/orders/detail/ORD-NONEXISTENT',
    method: 'GET'
  });
  assert('Safe handling of non-existent or unauthorized order retrieval', [403, 404].includes(idorRes.status));

  console.log('\n========================================');
  console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('========================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSecuritySuite().catch((err) => {
  console.error('Test suite failed unexpectedly:', err);
  process.exit(1);
});
