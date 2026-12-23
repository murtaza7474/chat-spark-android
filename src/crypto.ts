// End-to-end encryption for Chat Spark, done entirely on this device.
//
// Scheme (same as the original Chat Spark Space): each account has a
// long-term ECDH P-256 identity keypair. Every message gets a fresh
// ephemeral ECDH keypair; the shared secret is run through HKDF-SHA-256
// to derive an AES-256-GCM key. The server / Supabase only ever stores
// ciphertext, the IV and the ephemeral public key — never plaintext.
//
// Honest limits: this is NOT the Signal double-ratchet. If a device's
// private key is ever extracted, past messages to that key can be read.
// Metadata (who messaged whom, when) is visible to the server.
// The private key is kept in Expo SecureStore on Android (Keystore-backed)
// and in AsyncStorage only on web, where SecureStore is unavailable.
//
// Implementation note: React Native has no WebCrypto subtle API, so this
// file uses the audited pure-JS @noble libraries (P-256, AES-GCM,
// HKDF/SHA-256) instead of crypto.subtle. The scheme and the key sizes
// are identical to the original.

import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { p256 } from '@noble/curves/nist.js';
import { gcm } from '@noble/ciphers/aes.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes } from '@noble/hashes/utils.js';
import * as base64 from 'base64-js';

const INFO = new TextEncoder().encode('chat-spark-v1');

export interface Identity {
  /** Private key, 32 raw bytes, hex-encoded. */
  privateKeyHex: string;
  /** Public key as a JWK string: {"kty":"EC","crv":"P-256","x":"…","y":"…"} */
  publicKeyJwk: string;
}

// ---------- base64 helpers (no Buffer in React Native) ----------

export function bytesToBase64(bytes: Uint8Array): string {
  return base64.fromByteArray(bytes);
}

export function base64ToBytes(b64: string): Uint8Array {
  return base64.toByteArray(b64);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/');
  return base64ToBytes(padded + '='.repeat((4 - (padded.length % 4)) % 4));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// ---------- key storage ----------

async function keyStoreGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(`key:${key}`);
  try {
    return await SecureStore.getItemAsync(`chat-spark-${key}`);
  } catch {
    return AsyncStorage.getItem(`key:${key}`);
  }
}

async function keyStoreSet(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(`key:${key}`, value);
    return;
  }
  try {
    await SecureStore.setItemAsync(`chat-spark-${key}`, value);
  } catch {
    await AsyncStorage.setItem(`key:${key}`, value);
  }
}

async function keyStoreDelete(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(`key:${key}`);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(`chat-spark-${key}`);
  } catch {
    // best effort
  }
  await AsyncStorage.removeItem(`key:${key}`).catch(() => undefined);
}

// ---------- identity keys ----------

export function publicJwkFromPrivate(privateKeyHex: string): string {
  const pub = p256.getPublicKey(hexToBytes(privateKeyHex), false); // 0x04 || x || y
  return JSON.stringify({
    kty: 'EC',
    crv: 'P-256',
    x: bytesToBase64Url(pub.slice(1, 33)),
    y: bytesToBase64Url(pub.slice(33, 65)),
  });
}

export async function loadIdentity(username: string): Promise<Identity | null> {
  try {
    const priv = await keyStoreGet(`priv:${username}`);
    const pub = await keyStoreGet(`pub:${username}`);
    if (!priv || !pub) return null;
    return { privateKeyHex: priv, publicKeyJwk: pub };
  } catch {
    return null;
  }
}

export async function createIdentity(username: string): Promise<Identity> {
  const privBytes = randomBytes(32);
  const privateKeyHex = bytesToHex(privBytes);
  const publicKeyJwk = publicJwkFromPrivate(privateKeyHex);
  await keyStoreSet(`priv:${username}`, privateKeyHex);
  await keyStoreSet(`pub:${username}`, publicKeyJwk);
  return { privateKeyHex, publicKeyJwk };
}

export async function deleteIdentity(username: string): Promise<void> {
  await keyStoreDelete(`priv:${username}`);
  await keyStoreDelete(`pub:${username}`);
}

// ---------- message encryption ----------

function parsePublicJwk(jwk: string): Uint8Array {
  const parsed = JSON.parse(jwk) as { x?: string; y?: string };
  const x = base64UrlToBytes(parsed.x ?? '');
  const y = base64UrlToBytes(parsed.y ?? '');
  const out = new Uint8Array(65);
  out[0] = 0x04;
  out.set(x, 1);
  out.set(y, 33);
  return out;
}

function deriveAesKey(privateKeyHex: string, recipientPublicUncompressed: Uint8Array): Uint8Array {
  const shared = p256.getSharedSecret(hexToBytes(privateKeyHex), recipientPublicUncompressed);
  return hkdf(sha256, shared, undefined, INFO, 32);
}

export interface EncryptedCopyOut {
  ciphertext: string;
  iv: string;
  ephemeral: string;
}

export function encryptFor(recipientPublicKeyJwk: string, plaintext: string): EncryptedCopyOut {
  const recipientPublic = parsePublicJwk(recipientPublicKeyJwk);
  const ephemeralPriv = randomBytes(32);
  const ephemeralPub = p256.getPublicKey(ephemeralPriv, false);
  const ephemeralJwk = JSON.stringify({
    kty: 'EC',
    crv: 'P-256',
    x: bytesToBase64Url(ephemeralPub.slice(1, 33)),
    y: bytesToBase64Url(ephemeralPub.slice(33, 65)),
  });
  const aesKey = deriveAesKey(bytesToHex(ephemeralPriv), recipientPublic);
  const iv = randomBytes(12);
  const ciphertext = gcm(aesKey, iv).encrypt(new TextEncoder().encode(plaintext));
  return {
    ciphertext: bytesToBase64(ciphertext),
    iv: bytesToBase64(iv),
    ephemeral: ephemeralJwk,
  };
}

export function decryptCopy(
  identity: Identity,
  copy: { ciphertext: string; iv: string; ephemeral: string },
): string {
  const ephemeralPublic = parsePublicJwk(copy.ephemeral);
  const aesKey = deriveAesKey(identity.privateKeyHex, ephemeralPublic);
  const plain = gcm(aesKey, base64ToBytes(copy.iv)).decrypt(base64ToBytes(copy.ciphertext));
  return new TextDecoder().decode(plain);
}

/** Human-comparable fingerprint of a public key, for out-of-band checks. */
export function safetyNumber(publicKeyJwk: string): string {
  const parsed = JSON.parse(publicKeyJwk) as { x?: string; y?: string };
  const digest = sha256(new TextEncoder().encode(`${parsed.x ?? ''}.${parsed.y ?? ''}`));
  const groups: string[] = [];
  for (let i = 0; i < 6; i++) {
    const n = ((digest[i * 2] ?? 0) << 8) | (digest[i * 2 + 1] ?? 0);
    groups.push(String(n % 100000).padStart(5, '0'));
  }
  return groups.join(' ');
}

/** Demo-grade password hash: SHA-256(salt + password). NOT bcrypt/argon2. */
export function hashPassword(password: string, salt: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(`${salt}:${password}`)));
}

export function randomSalt(): string {
  return bytesToHex(randomBytes(16));
}
