import type http from 'http';
import type { NextFunction, Request, Response } from 'express';
import { verifyRemoteToken } from './services/remoteAuth.js';

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const NATIVE_SHELL_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
  'http://localhost',
]);

function extractHostnameWithoutPort(hostHeader: string | undefined): string {
  const first = String(hostHeader || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  if (first.startsWith('[')) {
    const closeIdx = first.indexOf(']');
    return closeIdx > 0 ? first.slice(0, closeIdx + 1) : first;
  }
  const colonIdx = first.indexOf(':');
  return colonIdx > 0 ? first.slice(0, colonIdx) : first;
}

export function isLocalIncomingMessage(req: http.IncomingMessage): boolean {
  const headers = req.headers;
  const proxyHeaders = [
    headers['x-forwarded-for'],
    headers['cf-connecting-ip'],
    headers['x-real-ip'],
    headers['forwarded'],
    headers['x-forwarded-host'],
  ];
  if (proxyHeaders.some((val) => val && String(val).trim().length > 0)) {
    return false;
  }
  const remoteIp = req.socket?.remoteAddress || '';
  if (!LOOPBACK_IPS.has(remoteIp)) {
    return false;
  }
  const hostName = extractHostnameWithoutPort(
    typeof headers.host === 'string' ? headers.host : undefined,
  );
  if (hostName && !LOOPBACK_HOSTS.has(hostName)) {
    return false;
  }
  return true;
}

export function isLocalRequest(req: Request): boolean {
  if (!isLocalIncomingMessage(req)) {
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

export function isCapacitorOrigin(origin: string | undefined): boolean {
  return Boolean(origin && NATIVE_SHELL_ORIGINS.has(origin.toLowerCase()));
}

function isSameOriginMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  const origin = req.header('origin');
  if (!origin) return true;
  if (
    isCapacitorOrigin(origin) &&
    (hasValidToken(req) ||
      req.path === '/remote/auth' ||
      req.path === '/remote/claim' ||
      req.path === '/relay/pair')
  ) {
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
  '/relay/pair',
  '/relay/status',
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
