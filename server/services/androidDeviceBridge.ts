import { getStore, makeId, saveStore } from '../store.js';
import { broadcastRemoteEvent, dispatchDeviceActionToAndroid } from './remoteHub.js';
import type {
  AndroidDeviceActionRecord,
  AndroidDeviceActionType,
  AndroidPermissionsConfig,
} from '../../src/types.js';

const VALID_ACTIONS: Set<string> = new Set([
  'get_status',
  'read_location',
  'capture_photo',
  'send_notification',
  'vibrate',
  'torch_on',
  'torch_off',
  'speak_tts',
  'write_clipboard',
  'read_clipboard',
  'dial_phone',
  'open_sms',
  'open_whatsapp',
  'open_maps',
  'open_app',
  'system_global_action',
  'accessibility_click_text',
]);

function checkPermission(
  perms: AndroidPermissionsConfig,
  action: AndroidDeviceActionType,
): { allowed: boolean; reason?: string } {
  if (!perms.deviceControlEnabled) {
    return { allowed: false, reason: 'Android remote control Kill Switch is currently OFF.' };
  }
  switch (action) {
    case 'capture_photo':
      return perms.allowRemoteCamera
        ? { allowed: true }
        : { allowed: false, reason: 'Remote camera permission is disabled in Remote settings.' };
    case 'read_location':
      return perms.allowRemoteLocation
        ? { allowed: true }
        : { allowed: false, reason: 'Remote GPS location permission is disabled.' };
    case 'send_notification':
    case 'vibrate':
    case 'torch_on':
    case 'torch_off':
    case 'speak_tts':
      return perms.allowRemoteNotifications
        ? { allowed: true }
        : { allowed: false, reason: 'Remote notifications/alerts permission is disabled.' };
    case 'dial_phone':
    case 'open_sms':
    case 'open_whatsapp':
    case 'open_maps':
    case 'open_app':
      return perms.allowRemoteAppLaunch
        ? { allowed: true }
        : { allowed: false, reason: 'Remote app launch permission is disabled.' };
    case 'write_clipboard':
    case 'read_clipboard':
    case 'system_global_action':
    case 'accessibility_click_text':
      return perms.allowRemoteSystemActions
        ? { allowed: true }
        : { allowed: false, reason: 'Remote system/accessibility actions are disabled.' };
    case 'get_status':
    default:
      return { allowed: true };
  }
}

export async function executeAndroidDeviceAction(opts: {
  action: string;
  params: Record<string, unknown>;
  requestedBy: string;
}): Promise<AndroidDeviceActionRecord> {
  const db = getStore();
  const action = (VALID_ACTIONS.has(opts.action)
    ? opts.action
    : 'get_status') as AndroidDeviceActionType;
  const now = new Date().toISOString();

  const permCheck = checkPermission(db.remoteAccess.devicePermissions, action);
  if (!permCheck.allowed) {
    const denied: AndroidDeviceActionRecord = {
      id: makeId('devact'),
      action,
      params: opts.params,
      status: 'denied',
      summary: permCheck.reason || 'Action denied by remote permissions.',
      requestedBy: opts.requestedBy,
      createdAt: now,
      completedAt: now,
    };
    db.deviceActionLogs.unshift(denied);
    db.deviceActionLogs = db.deviceActionLogs.slice(0, 40);
    saveStore();
    broadcastRemoteEvent('device:action_log', { record: denied });
    return denied;
  }

  const dispatched = await dispatchDeviceActionToAndroid({
    action,
    params: opts.params,
  });

  let finalOk = dispatched.ok;
  let finalSummary = dispatched.summary;
  let finalData = dispatched.resultData;

  if (!finalOk && action === 'get_status' && db.latestAndroidTelemetry) {
    finalOk = true;
    const t = db.latestAndroidTelemetry;
    finalSummary = `সর্বশেষ Android স্ট্যাটাস (${t.deviceName}): Battery ${t.batteryLevel ?? '?'}%, Network ${t.networkType || 'unknown'}`;
    finalData = t as unknown as Record<string, unknown>;
  }

  const record: AndroidDeviceActionRecord = {
    id: makeId('devact'),
    action,
    params: opts.params,
    status: finalOk ? 'completed' : 'failed',
    summary: finalSummary,
    resultData: finalData,
    previewImageDataUrl: dispatched.previewImageDataUrl,
    requestedBy: opts.requestedBy,
    createdAt: now,
    completedAt: new Date().toISOString(),
  };

  db.deviceActionLogs.unshift(record);
  db.deviceActionLogs = db.deviceActionLogs.slice(0, 40);
  saveStore();
  broadcastRemoteEvent('device:action_log', { record });
  return record;
}
