import { useCallback, useEffect, useState } from 'react';
import { speakWithBrowserVoice } from '../utils/bengaliSpeech';
import type {
  AndroidDeviceActionType,
  AndroidTelemetrySnapshot,
  LanguageMode,
} from '../types';

export interface AndroidCapabilitiesState {
  notifications: 'granted' | 'denied' | 'default' | 'unsupported';
  location: 'granted' | 'prompt' | 'denied' | 'unsupported';
  camera: 'granted' | 'prompt' | 'denied' | 'unsupported';
  microphone: 'granted' | 'prompt' | 'denied' | 'unsupported';
  nativeApk: boolean;
}

interface UseAndroidBridgeOptions {
  token: string | null;
  role: 'host' | 'android';
  wsConnected: boolean;
  languageMode: LanguageMode;
  sendWsFrame: (frame: Record<string, unknown>) => boolean;
  onNotify: (msg: string) => void;
}

function safeLaunchExternalUri(uri: string): void {
  if (typeof document === 'undefined') return;
  const a = document.createElement('a');
  a.href = uri;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function useAndroidBridge({
  role,
  wsConnected,
  languageMode,
  sendWsFrame,
  onNotify,
}: UseAndroidBridgeOptions) {
  const [requestingAll, setRequestingAll] = useState(false);
  const [capabilities, setCapabilities] = useState<AndroidCapabilitiesState>({
    notifications:
      typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
    location: typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported',
    camera:
      typeof navigator !== 'undefined' && navigator.mediaDevices ? 'prompt' : 'unsupported',
    microphone:
      typeof navigator !== 'undefined' && navigator.mediaDevices ? 'prompt' : 'unsupported',
    nativeApk: typeof window !== 'undefined' && Boolean((window as unknown as { AndroidBridge?: unknown }).AndroidBridge),
  });

  const collectTelemetry = useCallback(async (): Promise<AndroidTelemetrySnapshot> => {
    const snap: AndroidTelemetrySnapshot = {
      deviceName: role === 'android' ? 'Android Remote PWA' : 'Web Browser Host',
      platform: capabilities.nativeApk ? 'native_apk' : 'pwa',
      updatedAt: new Date().toISOString(),
    };
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
      connection?: { effectiveType?: string };
    };
    if (nav.getBattery) {
      try {
        const bat = await nav.getBattery();
        snap.batteryLevel = Math.round(bat.level * 100);
        snap.batteryCharging = bat.charging;
      } catch {
        // Battery API unavailable
      }
    }
    if (nav.connection?.effectiveType) {
      snap.networkType = nav.connection.effectiveType;
    }
    return snap;
  }, [capabilities.nativeApk, role]);

  useEffect(() => {
    if (!wsConnected) return;
    void collectTelemetry().then((telemetry) => {
      sendWsFrame({ type: 'device:telemetry', telemetry });
    });
  }, [wsConnected, collectTelemetry, sendWsFrame]);

  const requestAllPermissions = useCallback(async () => {
    setRequestingAll(true);
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        const res = await Notification.requestPermission();
        setCapabilities((p) => ({ ...p, notifications: res }));
      }
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          stream.getTracks().forEach((t) => t.stop());
          setCapabilities((p) => ({ ...p, microphone: 'granted', camera: 'granted' }));
        } catch {
          setCapabilities((p) => ({ ...p, microphone: 'denied', camera: 'denied' }));
        }
      }
      if ('geolocation' in navigator) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            () => {
              setCapabilities((p) => ({ ...p, location: 'granted' }));
              resolve();
            },
            () => {
              setCapabilities((p) => ({ ...p, location: 'denied' }));
              resolve();
            },
            { timeout: 6000 },
          );
        });
      }
      onNotify('Android browser permissions updated.');
    } finally {
      setRequestingAll(false);
    }
  }, [onNotify]);

  const openNativeAccessibilitySettings = useCallback(() => {
    const bridge = (window as unknown as { AndroidBridge?: { openAccessibilitySettings?: () => void } })
      .AndroidBridge;
    if (bridge?.openAccessibilitySettings) {
      bridge.openAccessibilitySettings();
      return;
    }
    onNotify('Native Accessibility requires the Android Companion APK wrapper.');
  }, [onNotify]);

  const openNativeNotificationSettings = useCallback(() => {
    const bridge = (window as unknown as { AndroidBridge?: { openNotificationSettings?: () => void } })
      .AndroidBridge;
    if (bridge?.openNotificationSettings) {
      bridge.openNotificationSettings();
      return;
    }
    onNotify('Native Notification Listener requires the Android Companion APK wrapper.');
  }, [onNotify]);

  const executeLocalDeviceAction = useCallback(
    async (
      action: AndroidDeviceActionType,
      params: Record<string, unknown>,
    ): Promise<{
      ok: boolean;
      summary: string;
      resultData?: Record<string, unknown>;
      previewImageDataUrl?: string;
    }> => {
      switch (action) {
        case 'get_status': {
          const telemetry = await collectTelemetry();
          sendWsFrame({ type: 'device:telemetry', telemetry });
          return {
            ok: true,
            summary: `Battery ${telemetry.batteryLevel ?? 'N/A'}% · Network ${telemetry.networkType || 'online'}`,
            resultData: telemetry as unknown as Record<string, unknown>,
          };
        }
        case 'vibrate': {
          if ('vibrate' in navigator) {
            navigator.vibrate([220, 120, 220]);
            return { ok: true, summary: 'Device vibrated.' };
          }
          return { ok: false, summary: 'Vibration API unavailable on this device.' };
        }
        case 'speak_tts': {
          const text = String(params.message || params.target || 'ZARA active.');
          speakWithBrowserVoice({ text, languageMode });
          return { ok: true, summary: `Spoken: "${text.slice(0, 60)}"` };
        }
        case 'send_notification': {
          const title = String(params.target || 'ZARA Assistant');
          const body = String(params.message || 'Remote alert from ZARA');
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(title, { body });
            return { ok: true, summary: `Notification sent: ${title}` };
          }
          onNotify(`${title}: ${body}`);
          return { ok: true, summary: `In-app notification shown: ${title}` };
        }
        case 'read_location': {
          if (!('geolocation' in navigator)) {
            return { ok: false, summary: 'Geolocation unavailable.' };
          }
          return new Promise((resolve) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                const data = {
                  latitude: pos.coords.latitude,
                  longitude: pos.coords.longitude,
                  accuracyMeters: Math.round(pos.coords.accuracy),
                };
                resolve({
                  ok: true,
                  summary: `Location: ${data.latitude.toFixed(5)}, ${data.longitude.toFixed(5)}`,
                  resultData: data,
                });
              },
              (err) => resolve({ ok: false, summary: err.message || 'Location denied.' }),
              { timeout: 8000 },
            );
          });
        }
        case 'capture_photo': {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            const video = document.createElement('video');
            video.srcObject = stream;
            await video.play();
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth || 640;
            canvas.height = video.videoHeight || 480;
            canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
            stream.getTracks().forEach((t) => t.stop());
            const previewImageDataUrl = canvas.toDataURL('image/jpeg', 0.75);
            return { ok: true, summary: 'Camera snapshot captured.', previewImageDataUrl };
          } catch (err) {
            return {
              ok: false,
              summary: err instanceof Error ? err.message : 'Camera capture failed.',
            };
          }
        }
        case 'write_clipboard': {
          const text = String(params.message || params.target || '');
          await navigator.clipboard.writeText(text);
          return { ok: true, summary: 'Copied text to device clipboard.' };
        }
        case 'read_clipboard': {
          const clip = await navigator.clipboard.readText();
          return { ok: true, summary: `Clipboard: ${clip.slice(0, 80)}`, resultData: { text: clip } };
        }
        case 'dial_phone': {
          const phone = String(params.target || '').replace(/[^\d+]/g, '');
          if (!phone) return { ok: false, summary: 'Phone number missing.' };
          safeLaunchExternalUri(`tel:${phone}`);
          return { ok: true, summary: `Opened phone dialer for ${phone}` };
        }
        case 'open_sms': {
          const phone = String(params.target || '').replace(/[^\d+]/g, '');
          const body = String(params.message || '');
          safeLaunchExternalUri(`sms:${phone}?body=${encodeURIComponent(body)}`);
          return { ok: true, summary: `Opened SMS composer for ${phone || 'recipient'}` };
        }
        case 'open_whatsapp': {
          const phone = String(params.target || '').replace(/\D/g, '');
          const body = String(params.message || '');
          safeLaunchExternalUri(`https://wa.me/${phone}?text=${encodeURIComponent(body)}`);
          return { ok: true, summary: 'Opened WhatsApp.' };
        }
        case 'open_maps': {
          const q = String(params.target || params.message || '');
          safeLaunchExternalUri(`https://maps.google.com/?q=${encodeURIComponent(q)}`);
          return { ok: true, summary: `Opened Maps for "${q}"` };
        }
        default:
          return {
            ok: false,
            summary: `Action "${action}" requires the Native Android Companion APK bridge.`,
          };
      }
    },
    [collectTelemetry, languageMode, onNotify, sendWsFrame],
  );

  return {
    capabilities,
    requestingAll,
    requestAllPermissions,
    openNativeAccessibilitySettings,
    openNativeNotificationSettings,
    executeLocalDeviceAction,
  };
}
