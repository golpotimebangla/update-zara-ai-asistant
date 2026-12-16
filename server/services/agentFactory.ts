import { getStore, makeId, saveStore } from '../store.js';
import { resolveFemaleTtsVoice } from './femaleTts.js';
import { sanitizeToolkits } from './toolkits.js';
import type { AgentProfile, ThinkingMode } from '../../src/types.js';

export interface NewAgentInput {
  name: string;
  role?: string;
  description?: string;
  systemPrompt: string;
  toolkits?: unknown;
  defaultSearch?: boolean;
  defaultThinking?: ThinkingMode;
  voiceName?: string;
}

export function createAgentProfile(input: NewAgentInput): AgentProfile {
  const db = getStore();
  const name = String(input.name || '').trim();
  const toolkits = sanitizeToolkits(input.toolkits);
  const systemPrompt = String(input.systemPrompt || '').trim();
  if (!name) throw new Error('The agent needs a name.');
  if (!systemPrompt && !toolkits.length) throw new Error('The agent needs instructions (systemPrompt) or a toolkit.');
  if (db.agents.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`An agent named "${name}" already exists.`);
  }
  const agent: AgentProfile = {
    id: makeId('agent'),
    name,
    role: String(input.role || '').trim() || 'Custom Specialist',
    description: String(input.description || '').trim() || 'Specialist agent created by ZARA.',
    systemPrompt: systemPrompt || `You are ${name}, a focused specialist agent. Use your tools to do the user's tasks.`,
    defaultSearch: input.defaultSearch ?? true,
    defaultThinking: (input.defaultThinking || 'medium') as ThinkingMode,
    voiceName: resolveFemaleTtsVoice(input.voiceName, 'Aoede'),
    isCustom: true,
    enabled: true,
    ...(toolkits.length ? { toolkits } : {}),
  };
  db.agents.push(agent);
  saveStore();
  return agent;
}

export function updateAgentProfile(
  idOrName: string,
  patch: Partial<{
    name: string;
    role: string;
    description: string;
    systemPrompt: string;
    defaultSearch: boolean;
    defaultThinking: ThinkingMode;
    voiceName: string;
    enabled: boolean;
    toolkits: unknown;
  }>,
): AgentProfile | null {
  const db = getStore();
  const key = String(idOrName || '').trim().toLowerCase();
  const agent = db.agents.find(
    (a) => a.id.toLowerCase() === key || a.name.toLowerCase() === key,
  );
  if (!agent) return null;

  if (typeof patch.name === 'string' && patch.name.trim()) {
    agent.name = patch.name.trim().slice(0, 60);
  }
  if (typeof patch.role === 'string' && patch.role.trim()) {
    agent.role = patch.role.trim().slice(0, 100);
  }
  if (typeof patch.description === 'string' && patch.description.trim()) {
    agent.description = patch.description.trim().slice(0, 300);
  }
  if (typeof patch.systemPrompt === 'string' && patch.systemPrompt.trim()) {
    agent.systemPrompt = patch.systemPrompt.trim().slice(0, 5000);
  }
  if (typeof patch.defaultSearch === 'boolean') {
    agent.defaultSearch = patch.defaultSearch;
  }
  if (patch.defaultThinking && ['low', 'medium', 'high', 'xhigh'].includes(patch.defaultThinking)) {
    agent.defaultThinking = patch.defaultThinking;
  }
  if (typeof patch.voiceName === 'string' && patch.voiceName.trim()) {
    agent.voiceName = resolveFemaleTtsVoice(patch.voiceName, agent.voiceName);
  }
  if (typeof patch.enabled === 'boolean') {
    agent.enabled = agent.id === 'zara-core' ? true : patch.enabled;
  }
  if (patch.toolkits !== undefined) {
    agent.toolkits = sanitizeToolkits(patch.toolkits);
  }

  saveStore();
  return agent;
}

export function deleteCustomAgent(idOrName: string): AgentProfile | null {
  const db = getStore();
  const key = String(idOrName || '').trim().toLowerCase();
  const found = db.agents.find((a) => a.isCustom && (a.id.toLowerCase() === key || a.name.toLowerCase() === key));
  if (!found) return null;
  db.agents = db.agents.filter((a) => a.id !== found.id);
  saveStore();
  return found;
}
