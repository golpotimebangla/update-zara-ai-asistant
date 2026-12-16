import type http from 'http';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GEMINI_LIVE_MODEL,
  ZARA_FUNCTION_DECLARATIONS,
  createGeminiClientForKey,
  getGeminiApiKeys,
} from '../gemini.js';
import { makeApprovalRequester } from '../approvals.js';
import { getStore } from '../store.js';
import { resolveFemaleTtsVoice } from './femaleTts.js';
import { verifyRemoteToken } from './remoteAuth.js';
import { getToolkitDeclarations, getToolkitGuide } from './toolkits.js';
import { isCapacitorOrigin, isLocalIncomingMessage } from '../security.js';
import { buildZaraSystemInstruction, executeZaraToolAsync } from './zaraExecutor.js';

function isSameOriginOrNativeUpgrade(req: http.IncomingMessage, hasToken: boolean): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (hasToken && isCapacitorOrigin(origin)) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

export function attachRealtimeVoiceWebSocketServer(httpServer: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws/voice') {
      return;
    }

    const token = url.searchParams.get('token')?.trim() || '';
    const validToken = Boolean(token && verifyRemoteToken(token));

    if (!isSameOriginOrNativeUpgrade(req, validToken)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const isLocal = isLocalIncomingMessage(req);
    if (!isLocal && !validToken) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, async (ws) => {
      const sendClient = (payload: Record<string, unknown>) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      const keys = getGeminiApiKeys();
      if (keys.length === 0) {
        sendClient({
          type: 'error',
          message: 'GEMINI_API_KEY is missing for Gemini Live real-time voice.',
        });
        ws.close();
        return;
      }

      const db = getStore();
      const voiceName = resolveFemaleTtsVoice(
        url.searchParams.get('voice') || db.settings.voiceName,
        'Aoede',
      );
      const agent = db.agents.find((a) => a.id === 'zara-core') || db.agents[0];
      const systemInstruction =
        buildZaraSystemInstruction(agent, 'Realtime Voice Studio', 'voice') +
        getToolkitGuide(agent.toolkits);
      const liveDeclarations = [
        ...ZARA_FUNCTION_DECLARATIONS,
        ...getToolkitDeclarations(agent.toolkits),
      ];

      let session: Awaited<ReturnType<ReturnType<typeof createGeminiClientForKey>['live']['connect']>> | null = null;
      let closed = false;

      try {
        const liveAi = createGeminiClientForKey(keys[0], 'v1beta');
        session = await liveAi.live.connect({
          model: GEMINI_LIVE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            tools: [{ functionDeclarations: liveDeclarations }],
          },
          callbacks: {
            onopen: () => {
              sendClient({ type: 'ready', voice: voiceName, model: GEMINI_LIVE_MODEL });
            },
            onmessage: async (msg: LiveServerMessage) => {
              const serverContent = msg.serverContent;
              if (serverContent?.interrupted) {
                sendClient({ type: 'interrupted' });
              }
              if (serverContent?.turnComplete) {
                sendClient({ type: 'turn_complete' });
              }
              if (serverContent?.inputTranscription?.text) {
                sendClient({
                  type: 'input_transcript',
                  text: serverContent.inputTranscription.text,
                });
              }
              if (serverContent?.outputTranscription?.text) {
                sendClient({
                  type: 'output_transcript',
                  text: serverContent.outputTranscription.text,
                });
              }
              const parts = serverContent?.modelTurn?.parts || [];
              for (const part of parts) {
                if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
                  sendClient({
                    type: 'audio',
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType,
                  });
                } else if (part.text) {
                  sendClient({ type: 'text', text: part.text });
                }
              }

              const calls = msg.toolCall?.functionCalls || [];
              if (calls.length > 0 && session) {
                const functionResponses = [];
                for (const call of calls) {
                  const fnName = call.name || '';
                  if (!fnName) continue;
                  const { result, log } = await executeZaraToolAsync(
                    fnName,
                    (call.args || {}) as Record<string, unknown>,
                    {
                      requestedBy: 'Realtime Voice Studio',
                      channelType: 'web',
                      toolkits: agent.toolkits,
                      requestApproval: makeApprovalRequester((p) =>
                        sendClient({ type: 'approval', ...p }),
                      ),
                    },
                  );
                  sendClient({ type: 'tool', action: log });
                  functionResponses.push({
                    id: call.id,
                    name: fnName,
                    response: result,
                  });
                }
                if (functionResponses.length > 0 && !closed) {
                  session.sendToolResponse({ functionResponses });
                }
              }
            },
            onerror: (err) => {
              sendClient({
                type: 'error',
                message: err?.message || 'Live voice session error.',
              });
            },
            onclose: () => {
              if (!closed) {
                sendClient({ type: 'closed' });
              }
            },
          },
        });
      } catch (err) {
        sendClient({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to connect Gemini Live voice.',
        });
        ws.close();
        return;
      }

      ws.on('message', (raw) => {
        if (!session || closed) return;
        try {
          const msg = JSON.parse(raw.toString('utf-8')) as {
            type?: string;
            data?: string;
            mimeType?: string;
            text?: string;
          };
          if (msg.type === 'audio' && msg.data) {
            session.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: msg.mimeType || 'audio/pcm;rate=16000',
              },
            });
          } else if (msg.type === 'text' && msg.text) {
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            });
          }
        } catch {
          // Ignore malformed client voice frames
        }
      });

      ws.on('close', () => {
        closed = true;
        try {
          session?.close();
        } catch {
          // Already closed
        }
      });
    });
  });
}
