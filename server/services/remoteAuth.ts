import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { getStore, makeId, saveStore } from '../store.js';
import { isLocalRequest } from '../security.js';
import type { PairedDeviceRecord } from '../../src/types.js';

const DATA_DIR = process.env.ZARA_DATA_DIR?.trim()
  ? path.resolve(process.env.ZARA_DATA_DIR.trim())
  : path.resolve(process.cwd(), 'data');
const SESSION_KEY_FILE = path.join(DATA_DIR, 'session.key');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

let cachedSigningKey: Buffer | null = null;

function getSigningKey(): Buffer {
  const envSecret = process.env.REMOTE_SESSION_SECRET?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (cachedSigningKey) return cachedSigningKey;

  try {
    if (fs.existsSync(SESSION_KEY_FILE)) {
      const hex = fs.readFileSync(SESSION_KEY_FILE, 'utf-8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedSigningKey = Buffer.from(hex, 'hex');
        return cachedSigningKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.mkdirSync(path.dirname(SESSION_KEY_FILE), { recursive: true });
    fs.writeFileSync(SESSION_KEY_FILE, generated.toString('hex'), { mode: 0o600 });
    cachedSigningKey = generated;
    return cachedSigningKey;
  } catch {
    cachedSigningKey = crypto.randomBytes(32);
    return cachedSigningKey;
  }
}

export function isEnvRemoteSecretConfigured(): boolean {
  return Boolean(process.env.REMOTE_ACCESS_SECRET?.trim());
}

export function isRemotePasscodeConfigured(): boolean {
  if (isEnvRemoteSecretConfigured()) return true;
  const db = getStore();
  return Boolean(db.remoteAccess.passcodeHash && db.remoteAccess.passcodeSalt);
}

export function claimFirstRunPasscode(rawPasscode: string): { ok: boolean; error?: string } {
  if (isEnvRemoteSecretConfigured()) {
    return { ok: false, error: 'REMOTE_ACCESS_SECRET is already configured on the server.' };
  }
  const db = getStore();
  if (db.remoteAccess.passcodeHash && db.remoteAccess.passcodeSalt) {
    return { ok: false, error: 'Passcode has already been claimed. Enter your passcode to unlock.' };
  }
  const passcode = String(rawPasscode || '').trim();
  if (passcode.length < 4 || passcode.length > 64) {
    return { ok: false, error: 'Passcode must be between 4 and 64 characters.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(passcode, salt, 64).toString('hex');
  db.remoteAccess.passcodeSalt = salt;
  db.remoteAccess.passcodeHash = hash;
  saveStore();
  return { ok: true };
}

const attemptWindows = new Map<string, number[]>();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 10 * 60 * 1000;

export function verifyPasscode(rawPasscode: string, clientKey = 'global'): boolean {
  const now = Date.now();
  const attempts = (attemptWindows.get(clientKey) || []).filter((t) => now - t < WINDOW_MS);
  if (attempts.length >= MAX_ATTEMPTS) {
    return false;
  }

  const passcode = String(rawPasscode || '').trim();
  if (!passcode) return false;

  const envSecret = process.env.REMOTE_ACCESS_SECRET?.trim();
  if (envSecret) {
    const a = Buffer.from(passcode, 'utf-8');
    const b = Buffer.from(envSecret, 'utf-8');
    const match = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!match) {
      attempts.push(now);
      attemptWindows.set(clientKey, attempts);
    }
    return match;
  }

  const db = getStore();
  if (!db.remoteAccess.passcodeHash || !db.remoteAccess.passcodeSalt) {
    return false;
  }
  const derived = crypto.scryptSync(passcode, db.remoteAccess.passcodeSalt, 64);
  const stored = Buffer.from(db.remoteAccess.passcodeHash, 'hex');
  const match = derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
  if (!match) {
    attempts.push(now);
    attemptWindows.set(clientKey, attempts);
  }
  return match;
}

export interface TokenClaims {
  role: 'host' | 'android';
  sub: string;
  deviceName?: string;
  exp: number;
}

export function signRemoteToken(
  role: 'host' | 'android',
  subject: string,
  deviceName?: string,
): string {
  const claims: TokenClaims = {
    role,
    sub: subject,
    ...(deviceName ? { deviceName: deviceName.slice(0, 60) } : {}),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(claims), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyRemoteToken(token: string): TokenClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSigningKey())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as TokenClaims;
    if (!claims || typeof claims.exp !== 'number' || claims.exp < Date.now()) return null;
    if (claims.role !== 'host' && claims.role !== 'android') return null;
    if (claims.sub) {
      const db = getStore();
      const matched = (db.remoteAccess.pairedDevices || []).find((d) => d.id === claims.sub);
      if (matched?.revoked) return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function requireRemoteAuth(req: Request, res: Response, next: NextFunction): void {
  if (isLocalRequest(req)) {
    next();
    return;
  }
  const auth = req.header('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match || !verifyRemoteToken(match[1].trim())) {
    res.status(401).json({ error: 'Valid remote Bearer token is required.' });
    return;
  }
  next();
}

interface PairingEntry {
  code: string;
  label: string;
  expiresAt: number;
}

const pairingCodes = new Map<string, PairingEntry>();

export function createPairingCode(label: string): {
  code: string;
  label: string;
  expiresAt: string;
} {
  const now = Date.now();
  for (const [k, v] of pairingCodes.entries()) {
    if (v.expiresAt < now) pairingCodes.delete(k);
  }
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAt = now + 10 * 60 * 1000; // 10 minutes
  pairingCodes.set(code, { code, label: label.slice(0, 50), expiresAt });
  return { code, label, expiresAt: new Date(expiresAt).toISOString() };
}

export function consumePairingCode(
  rawCode: string,
  deviceName = 'Android Phone',
  channel: PairedDeviceRecord['channel'] = 'direct',
): { ok: true; device: PairedDeviceRecord } | { ok: false } {
  const code = String(rawCode || '').replace(/\D/g, '').trim();
  const entry = pairingCodes.get(code);
  if (!entry) return { ok: false };
  pairingCodes.delete(code);
  if (entry.expiresAt < Date.now()) return { ok: false };

  const now = new Date().toISOString();
  const cleanName = String(deviceName || entry.label || 'Android Phone')
    .trim()
    .slice(0, 60) || 'Android Phone';
  const device: PairedDeviceRecord = {
    id: makeId('dev'),
    deviceName: cleanName,
    role: 'android',
    channel,
    pairedAt: now,
    lastSeenAt: now,
    revoked: false,
  };
  const db = getStore();
  if (!Array.isArray(db.remoteAccess.pairedDevices)) {
    db.remoteAccess.pairedDevices = [];
  }
  db.remoteAccess.pairedDevices.unshift(device);
  db.remoteAccess.pairedDevices = db.remoteAccess.pairedDevices.slice(0, 25);
  saveStore();
  return { ok: true, device };
}

export function listPairedDevices(): PairedDeviceRecord[] {
  const db = getStore();
  return (db.remoteAccess.pairedDevices || []).filter((d) => !d.revoked);
}

export function touchPairedDevice(deviceId: string): void {
  if (!deviceId) return;
  const db = getStore();
  const dev = (db.remoteAccess.pairedDevices || []).find((d) => d.id === deviceId && !d.revoked);
  if (!dev) return;
  dev.lastSeenAt = new Date().toISOString();
  saveStore();
}

export function revokePairedDevice(deviceId: string): boolean {
  const db = getStore();
  const dev = (db.remoteAccess.pairedDevices || []).find((d) => d.id === deviceId);
  if (!dev) return false;
  dev.revoked = true;
  saveStore();
  return true;
}
