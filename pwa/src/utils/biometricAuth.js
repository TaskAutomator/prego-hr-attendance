import {
  SALT_BYTES,
  randomBytes,
  bytesToB64,
  b64ToBytes,
} from './vaultCrypto.js';

const RP_NAME = 'نظام الحضور والمأموريات المشفّر';

/**
 * Check whether this device & browser support platform biometrics (TouchID / FaceID / Android Fingerprint).
 */
export async function isBiometricAvailable() {
  try {
    if (
      typeof window === 'undefined' ||
      !window.PublicKeyCredential ||
      !navigator.credentials?.create ||
      !navigator.credentials?.get
    ) {
      return false;
    }
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Registers a platform biometric credential (fingerprint / FaceID) for the given employee account.
 * If the browser supports WebAuthn PRF, also returns a hardware-derived 32-byte key to wrap the vault key.
 */
export async function registerBiometricCredential({ usernameKey, displayName }) {
  const challenge = randomBytes(32);
  const prfSalt = randomBytes(32);
  const userId = new TextEncoder().encode(`prego-hr:${usernameKey}`).slice(0, 64);

  const credential = await navigator.credentials.create({
    publicKey: {
      rp: {
        name: RP_NAME,
        id: window.location.hostname,
      },
      user: {
        id: userId,
        name: usernameKey,
        displayName: displayName || usernameKey,
      },
      challenge,
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
      extensions: {
        prf: {
          eval: {
            first: prfSalt,
          },
        },
      },
    },
  });

  if (!credential) {
    throw new Error('تم إلغاء تسجيل البصمة');
  }

  const credIdB64 = bytesToB64(new Uint8Array(credential.rawId));
  const extResults = typeof credential.getClientExtensionResults === 'function'
    ? credential.getClientExtensionResults()
    : {};

  let prfKey = null;
  const prfOut = extResults?.prf?.results?.first;
  if (prfOut && prfOut.byteLength >= 32) {
    prfKey = await globalThis.crypto.subtle.importKey(
      'raw',
      new Uint8Array(prfOut).slice(0, 32),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  return {
    credentialId: credIdB64,
    prfSalt: bytesToB64(prfSalt),
    usesPrf: Boolean(prfKey),
    prfKey,
    registeredAt: new Date().toISOString(),
  };
}

/**
 * Prompts the user for live OS fingerprint / FaceID verification.
 * Returns { verified: true, prfKey } when authenticated.
 */
export async function verifyBiometricCredential(bioMeta) {
  if (!bioMeta?.credentialId) {
    throw new Error('البصمة غير مفعّلة لهذا الحساب');
  }
  const challenge = randomBytes(32);
  const allowId = b64ToBytes(bioMeta.credentialId);

  const extensions = {};
  if (bioMeta.usesPrf && bioMeta.prfSalt) {
    extensions.prf = {
      eval: {
        first: b64ToBytes(bioMeta.prfSalt),
      },
    };
  }

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [
        {
          type: 'public-key',
          id: allowId,
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60000,
      extensions,
    },
  });

  if (!assertion) {
    throw new Error('لم يتم التحقق من البصمة');
  }

  const gotId = bytesToB64(new Uint8Array(assertion.rawId));
  if (gotId !== bioMeta.credentialId) {
    throw new Error('بيانات البصمة غير مطابقة لهذا الحساب');
  }

  let prfKey = null;
  if (bioMeta.usesPrf) {
    const extResults = typeof assertion.getClientExtensionResults === 'function'
      ? assertion.getClientExtensionResults()
      : {};
    const prfOut = extResults?.prf?.results?.first;
    if (prfOut && prfOut.byteLength >= 32) {
      prfKey = await globalThis.crypto.subtle.importKey(
        'raw',
        new Uint8Array(prfOut).slice(0, 32),
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    }
  }

  return { verified: true, prfKey };
}

/**
 * Hint the browser's built-in password manager (Chrome / Edge / Android) to offer saving credentials.
 */
export async function offerBrowserPasswordSave(username, password, displayName) {
  try {
    if (typeof window !== 'undefined' && window.PasswordCredential && navigator.credentials?.store) {
      const cred = new window.PasswordCredential({
        id: username,
        password,
        name: displayName || username,
      });
      await navigator.credentials.store(cred);
    }
  } catch {
    // Ignore on browsers without Credential Management API (Safari uses standard form autofill)
  }
}

export { SALT_BYTES };
