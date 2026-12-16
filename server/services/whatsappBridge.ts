import crypto from 'crypto';
import { getStore, makeId, saveStore } from '../store.js';
import { broadcastCallUpdated, broadcastIncomingCall } from './remoteHub.js';
import type { WhatsAppCallRecord } from '../../src/types.js';

export function sanitizePhoneNumber(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\s()-]/g, '');
  if (!cleaned) return '';
  const withPlus = cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
  if (!/^\+[1-9]\d{7,14}$/.test(withPlus)) {
    return '';
  }
  return withPlus;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim(),
  );
}

export function getWhatsAppVerifyToken(): string {
  return process.env.WHATSAPP_VERIFY_TOKEN?.trim() || '';
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer,
  signatureHeader?: string,
): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (!appSecret) {
    return false;
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice(7).trim();
  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function initiateOutboundWhatsAppCall(opts: {
  toPhone?: string;
  reason: string;
  spokenPrompt?: string;
}): Promise<{ call: WhatsAppCallRecord; metaApiNote: string }> {
  const db = getStore();
  const resolvedPhone =
    sanitizePhoneNumber(opts.toPhone || '') ||
    sanitizePhoneNumber(db.remoteAccess.defaultPhoneNumber || '');

  const channel: WhatsAppCallRecord['channel'] =
    isWhatsAppConfigured() && resolvedPhone ? 'whatsapp_cloud' : 'android_remote_call';

  const digits = resolvedPhone.replace(/^\+/, '');
  const promptText =
    opts.spokenPrompt?.trim() ||
    'স্বাগতম! আমি জারা। বলুন এখন কী কাজ করতে হবে?';

  const whatsappDeepLink = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(promptText)}`
    : undefined;

  const record: WhatsAppCallRecord = {
    id: makeId('call'),
    direction: 'outbound',
    channel,
    targetPhone: resolvedPhone || 'Paired Android Remote',
    reason: opts.reason.slice(0, 120),
    spokenPrompt: promptText.slice(0, 300),
    status: 'ringing',
    actionsExecuted: [],
    whatsappDeepLink,
    createdAt: new Date().toISOString(),
  };

  let metaApiNote =
    channel === 'android_remote_call'
      ? 'Android Remote ওয়েব-কল রিং করা হয়েছে (WhatsApp Cloud API সেট না থাকায় direct remote bridge সক্রিয়)।'
      : 'WhatsApp কল অনুরোধ পাঠানো হয়েছে।';

  if (channel === 'whatsapp_cloud' && resolvedPhone) {
    try {
      const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
      const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: resolvedPhone.replace(/^\+/, ''),
          type: 'text',
          text: { body: `ZARA Calling (${record.reason}): ${promptText}` },
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { messages?: Array<{ id?: string }> };
        record.metaCallId = json.messages?.[0]?.id;
        metaApiNote = `WhatsApp অ্যালার্ট ও ইন্টারেক্টিভ কল ${resolvedPhone}-এ পাঠানো হয়েছে।`;
      } else {
        metaApiNote = `WhatsApp Cloud API ${resp.status} ফেরত দিয়েছে — রিমোট ওয়েব-কল চালু করা হয়েছে।`;
      }
    } catch {
      metaApiNote = 'WhatsApp API সংযোগে বিলম্ব — Android Remote কল সক্রিয় করা হয়েছে।';
    }
  }

  db.callLogs.unshift(record);
  db.callLogs = db.callLogs.slice(0, 40);
  saveStore();
  broadcastIncomingCall(record);

  return { call: record, metaApiNote };
}

export async function sendWhatsAppTextMessage(opts: {
  toPhone?: string;
  message: string;
}): Promise<{
  ok: boolean;
  targetPhone: string;
  deepLink?: string;
  messageId?: string;
  error?: string;
}> {
  const db = getStore();
  const targetPhone =
    sanitizePhoneNumber(opts.toPhone || '') ||
    sanitizePhoneNumber(db.remoteAccess.defaultPhoneNumber || '');
  const text = (opts.message || '').trim();

  if (!text) {
    return { ok: false, targetPhone, error: 'Message text is empty.' };
  }
  if (!targetPhone) {
    return { ok: false, targetPhone: '', error: 'No valid WhatsApp recipient phone number configured.' };
  }

  const digits = targetPhone.replace(/^\+/, '');
  const deepLink = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;

  if (!isWhatsAppConfigured()) {
    return {
      ok: false,
      targetPhone,
      deepLink,
      error: 'WHATSAPP_ACCESS_TOKEN not set; use deepLink to send manually.',
    };
  }

  try {
    const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
    const resp = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: digits,
        type: 'text',
        text: { body: text },
      }),
    });
    const data = (await resp.json()) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!resp.ok) {
      return {
        ok: false,
        targetPhone,
        deepLink,
        error: data.error?.message || `Meta API error (${resp.status})`,
      };
    }
    return {
      ok: true,
      targetPhone,
      deepLink,
      messageId: data.messages?.[0]?.id,
    };
  } catch (err) {
    return {
      ok: false,
      targetPhone,
      deepLink,
      error: err instanceof Error ? err.message : 'Network error sending WhatsApp message.',
    };
  }
}

export function updateCallRecordStatus(
  id: string,
  patch: {
    status?: WhatsAppCallRecord['status'];
    endedAt?: string;
    transcriptSummary?: string;
    appendAction?: string;
  },
): WhatsAppCallRecord | null {
  const db = getStore();
  const call = db.callLogs.find((c) => c.id === id);
  if (!call) return null;

  if (patch.status) call.status = patch.status;
  if (patch.endedAt) call.endedAt = patch.endedAt;
  if (patch.transcriptSummary !== undefined) call.transcriptSummary = patch.transcriptSummary;
  if (patch.appendAction) {
    call.actionsExecuted = [...(call.actionsExecuted || []), patch.appendAction].slice(0, 20);
  }
  saveStore();
  broadcastCallUpdated(call);
  return call;
}

export async function downloadWhatsAppMedia(
  mediaId: string,
): Promise<{ base64: string; mimeType: string } | null> {
  if (!isWhatsAppConfigured() || !mediaId) return null;
  const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  try {
    const metaResp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!metaResp.ok) return null;
    const metaJson = (await metaResp.json()) as { url?: string; mime_type?: string };
    if (!metaJson.url) return null;

    const mediaResp = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!mediaResp.ok) return null;
    const arr = Buffer.from(await mediaResp.arrayBuffer());
    return {
      base64: arr.toString('base64'),
      mimeType: (metaJson.mime_type || 'audio/ogg').split(';')[0].trim(),
    };
  } catch {
    return null;
  }
}
