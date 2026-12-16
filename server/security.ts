import type { NextFunction, Request, Response } from 'express';
import { verifyRemoteToken } from './services/remoteAuth.js';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const NATIVE_SHELL_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost',
]);

export function isLocalRequest(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded && String(forwarded).trim()) {
    return false;
  }
  const remoteIp = req.socket?.remoteAddress || req.ip || '';
  return LOOPBACK_IPS.has(remoteIp);
}

export function hasValidToken(req: Request): boolean {
  const auth = req.header('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) return false;
  return Boolean(verifyRemoteToken(match[1].trim()));
}

function isCapacitorOrigin(origin: string | undefined): boolean {
  return Boolean(origin && NATIVE_SHELL_ORIGINS.has(origin.toLowerCase()));
}

function isSameOriginMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const origin = req.header('origin');
  if (!origin) return true;
  if (isCapacitorOrigin(origin) && (hasValidToken(req) || req.path === '/remote/auth' || req.path === '/remote/claim')) {
    return true;
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.header('x-forwarded-host') || req.header('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

const PUBLIC_API_PATHS = new Set([
  '/session',
  '/version',
  '/remote/status',
  '/remote/claim',
  '/remote/auth',
  '/whatsapp/webhook',
]);

export function apiGuard(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header('origin');
  if (isCapacitorOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin!);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }

  const reqPath = req.path || '/';
  if (reqPath !== '/whatsapp/webhook' && !isSameOriginMutation(req)) {
    res.status(403).json({ error: 'Cross-site request rejected.' });
    return;
  }

  if (PUBLIC_API_PATHS.has(reqPath)) {
    next();
    return;
  }

  if (isLocalRequest(req) || hasValidToken(req)) {
    next();
    return;
  }

  res.status(401).json({ error: 'Unlock required to access ZARA API.' });
}
