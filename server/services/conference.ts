import { getStore, makeId, saveStore } from '../store.js';
import { completeTextWithFailover } from './brainManager.js';
import { createYtProjectFromAi } from './ytStudio.js';
import { generateSocialCampaignWithAi } from './socialMedia.js';
import type {
  AgentProfile,
  BrainProviderId,
  ConferenceAssignment,
  ConferenceSession,
  ConferenceTurn,
} from '../../src/types.js';

export function listConferences(): ConferenceSession[] {
  return getStore().conferences;
}

export function getConference(id: string): ConferenceSession | undefined {
  return getStore().conferences.find((c) => c.id === id);
}

export function buildAgentLiveWorkSummary(agent: AgentProfile): string {
  const db = getStore();

  if (agent.id === 'zara-core') {
    const activeCount = db.agents.filter((a) => a.id !== 'zara-core' && a.enabled !== false).length;
    const pausedCount = db.agents.filter((a) => a.id !== 'zara-core' && a.enabled === false).length;
    const openTasks = db.tasks.filter((t) => t.status === 'todo').length;
    return [
      `Master Boss controlling ${activeCount} active agents (${pausedCount} paused) plus direct PC Software Control (${process.platform}, ${db.pcControl.actionLogs.length} recent PC action(s)).`,
      `Workspace overview: ${db.memories.length} memories, ${openTasks} open tasks, ${db.ytProjects.length} YT Studio projects, ${db.socialAccounts.length} connected social accounts.`,
    ].join(' ');
  }

  if (agent.id === 'yt-agent' || agent.toolkits?.includes('yt_studio')) {
    const projs = db.ytProjects.slice(0, 4);
    if (projs.length === 0) {
      return 'No YT Studio video projects created yet; ready to generate AI Story, Characters, Scenes, Video+Voice, Thumbnail+SEO, and schedule YouTube uploads.';
    }
    const list = projs
      .map(
        (p) =>
          `"${p.storyTitle}" (${p.scenes.length} scenes, voice: ${p.fullVoiceAudioDataUrl ? 'ready' : 'pending'}, upload: ${p.uploadStatus?.status || 'draft'})`,
      )
      .join('; ');
    return `Managing ${db.ytProjects.length} YT Studio project(s): ${list}.`;
  }

  if (agent.id === 'social-agent' || agent.toolkits?.includes('social_media')) {
    const accs = db.socialAccounts;
    const posts = db.socialPosts;
    const accDesc =
      accs.length > 0
        ? accs.map((a) => `${a.platform}:${a.accountName}`).join(', ')
        : 'No external social accounts connected yet';
    return `Connected accounts (${accs.length}): ${accDesc}. Campaign drafts/posts: ${posts.length}.`;
  }

  const threads = db.threads.filter((t) => t.agentId === agent.id);
  const recentMsgs = db.messages
    .filter((m) => threads.some((t) => t.id === m.threadId) && m.role === 'user')
    .slice(-2)
    .map((m) => m.content.slice(0, 70));
  const matchingTasks = db.tasks.filter(
    (t) =>
      t.status === 'todo' &&
      (t.title.toLowerCase().includes(agent.name.toLowerCase()) ||
        t.notes.toLowerCase().includes(agent.name.toLowerCase())),
  );

  const parts: string[] = [
    `${threads.length} conversation thread(s) handled`,
    `${matchingTasks.length} assigned open task(s)`,
  ];
  if (recentMsgs.length > 0) {
    parts.push(`Recent focus: ${recentMsgs.join(' | ')}`);
  }
  return `${parts.join('. ')}.`;
}

function defaultBossFallbackOpening(
  lang: 'bn' | 'en',
  topic: string,
  participants: AgentProfile[],
): string {
  const names = participants.filter((p) => p.id !== 'zara-core').map((p) => p.name).join(', ');
  if (lang === 'bn') {
    return `স্বাগতম কনফারেন্স রুমে! আমি জারা, আজকের মিটিংয়ের বস ও সমন্বয়ক। আমাদের সাথে আছেন: ${names}। আলোচনার বিষয়: "${topic}"। প্রত্যেকে সংক্ষেপে নিজের কাজের বিবরণ দিন এবং নতুন কাজের জন্য প্রস্তুত থাকুন।`;
  }
  return `Welcome to the Agent Conference! I am ZARA, leading today's session on "${topic}" with ${names}. Every agent will now share their current work report and readiness for new assignments.`;
}

function defaultAgentFallbackReport(agent: AgentProfile, summary: string, lang: 'bn' | 'en'): string {
  if (lang === 'bn') {
    return `আমি ${agent.name} (${agent.role})। আমার বর্তমান কাজের অবস্থান: ${summary} আপনি যেকোনো নতুন কাজ দিলে আমি এখনই শুরু করতে প্রস্তুত।`;
  }
  return `I am ${agent.name} (${agent.role}). Current work status: ${summary} Ready for new assignments.`;
}

export async function createOrOpenConference(opts?: {
  topic?: string;
  includePaused?: boolean;
  runRollCall?: boolean;
  language?: 'bn' | 'en';
  preferredBrain?: BrainProviderId;
}): Promise<ConferenceSession> {
  const db = getStore();
  const now = new Date().toISOString();
  const topic = String(opts?.topic || 'Team Sync, Status Reports & Task Assignments').trim();
  const lang: 'bn' | 'en' = opts?.language === 'en' ? 'en' : db.settings.languageMode === 'en' ? 'en' : 'bn';

  const eligibleAgents = db.agents.filter(
    (a) => a.id === 'zara-core' || opts?.includePaused || a.enabled !== false,
  );
  const participantIds = eligibleAgents.map((a) => a.id);

  const session: ConferenceSession = {
    id: makeId('conf'),
    title: topic.slice(0, 80),
    topic,
    bossAgentId: 'zara-core',
    participantAgentIds: participantIds,
    status: 'active',
    turns: [],
    assignments: [],
    createdAt: now,
    updatedAt: now,
  };

  db.conferences.unshift(session);
  db.conferences = db.conferences.slice(0, 20);
  saveStore();

  if (opts?.runRollCall !== false) {
    await runConferenceRollCall(session.id, lang, opts?.preferredBrain);
  }

  return session;
}

export async function addAllAgentsToConference(conferenceId: string): Promise<ConferenceSession> {
  const db = getStore();
  const session = getConference(conferenceId);
  if (!session) throw new Error('Conference session not found.');

  session.participantAgentIds = db.agents
    .filter((a) => a.id === 'zara-core' || a.enabled !== false)
    .map((a) => a.id);
  session.updatedAt = new Date().toISOString();
  saveStore();
  return session;
}

export function toggleConferenceParticipant(
  conferenceId: string,
  agentId: string,
  present: boolean,
): ConferenceSession {
  const db = getStore();
  const session = getConference(conferenceId);
  if (!session) throw new Error('Conference session not found.');
  if (agentId === 'zara-core') return session; // Boss always remains in the conference

  const exists = db.agents.some((a) => a.id === agentId);
  if (!exists) throw new Error('Agent not found.');

  const set = new Set(session.participantAgentIds);
  if (present) set.add(agentId);
  else set.delete(agentId);
  session.participantAgentIds = ['zara-core', ...[...set].filter((id) => id !== 'zara-core')];
  session.updatedAt = new Date().toISOString();
  saveStore();
  return session;
}

export async function runConferenceRollCall(
  conferenceId: string,
  lang: 'bn' | 'en' = 'bn',
  preferredBrain?: BrainProviderId,
): Promise<ConferenceSession> {
  const db = getStore();
  const session = getConference(conferenceId);
  if (!session) throw new Error('Conference session not found.');

  const participants = session.participantAgentIds
    .map((id) => db.agents.find((a) => a.id === id))
    .filter((a): a is AgentProfile => Boolean(a));

  const boss = participants.find((a) => a.id === 'zara-core') || db.agents[0];
  const specialists = participants.filter((a) => a.id !== boss.id);

  // Boss opening turn
  const bossWorkSummary = buildAgentLiveWorkSummary(boss);
  let bossContent = defaultBossFallbackOpening(lang, session.topic, participants);
  let bossBrain: BrainProviderId | undefined;
  try {
    const out = await completeTextWithFailover({
      systemInstruction:
        `${boss.systemPrompt}\nNEVER say "নমস্কার". Always use "স্বাগতম" or "হ্যালো". You are the BOSS / Chair presiding over a live multi-agent team conference.`,
      userPrompt: [
        `Language: ${lang === 'bn' ? 'Natural Bengali (বাংলা script)' : 'English'}.`,
        `Conference Topic: ${session.topic}`,
        `Participants: ${specialists.map((s) => `${s.name} (${s.role})`).join(', ')}.`,
        `Your live system overview: ${bossWorkSummary}`,
        `Open the conference in 2-3 crisp executive sentences as Boss ZARA, welcoming everyone and asking each specialist for their work report.`,
      ].join('\n'),
      preferredBrain,
    });
    if (out.text.trim()) {
      bossContent = out.text.trim();
      bossBrain = out.brainUsed;
    }
  } catch {
    // Fallback already prepared
  }

  session.turns.push({
    id: makeId('cturn'),
    speakerType: 'boss',
    agentId: boss.id,
    speakerName: `${boss.name} (Boss)`,
    speakerRole: 'Master Orchestrator & Meeting Chair',
    voiceName: boss.voiceName,
    content: bossContent,
    workSummaryUsed: bossWorkSummary,
    brainUsed: bossBrain,
    createdAt: new Date().toISOString(),
  });

  // All specialist agents deliver their work status report in parallel
  const specialistTurns = await Promise.all(
    specialists.map(async (agent): Promise<ConferenceTurn> => {
      const workSummary = buildAgentLiveWorkSummary(agent);
      let content = defaultAgentFallbackReport(agent, workSummary, lang);
      let brainUsed: BrainProviderId | undefined;
      try {
        const out = await completeTextWithFailover({
          systemInstruction:
            `${agent.systemPrompt}\nYou are speaking live in a multi-agent conference chaired by Boss ZARA. NEVER say "নমস্কার". Keep your briefing crisp (2-3 sentences).`,
          userPrompt: [
            `Language: ${lang === 'bn' ? 'Natural Bengali (বাংলা script)' : 'English'}.`,
            `Conference Topic: ${session.topic}`,
            `Your Real Live Work Data: ${workSummary}`,
            `Report clearly to the User and Boss ZARA: (1) what you have handled/built so far based strictly on the real data above, and (2) what new task you are ready to take next.`,
          ].join('\n'),
          preferredBrain,
        });
        if (out.text.trim()) {
          content = out.text.trim();
          brainUsed = out.brainUsed;
        }
      } catch {
        // Fallback already prepared
      }

      return {
        id: makeId('cturn'),
        speakerType: 'agent',
        agentId: agent.id,
        speakerName: agent.name,
        speakerRole: agent.role,
        voiceName: agent.voiceName,
        content,
        workSummaryUsed: workSummary,
        brainUsed,
        createdAt: new Date().toISOString(),
      };
    }),
  );

  session.turns.push(...specialistTurns);
  session.updatedAt = new Date().toISOString();
  saveStore();
  return session;
}

export async function submitConferenceUserTurn(
  conferenceId: string,
  input: {
    content: string;
    targetAgentIds?: string[];
    language?: 'bn' | 'en';
    preferredBrain?: BrainProviderId;
  },
): Promise<{ session: ConferenceSession; newTurns: ConferenceTurn[] }> {
  const db = getStore();
  const session = getConference(conferenceId);
  if (!session) throw new Error('Conference session not found.');

  const text = String(input.content || '').trim();
  if (!text) throw new Error('Message content is required.');

  const lang: 'bn' | 'en' = input.language === 'en' ? 'en' : db.settings.languageMode === 'en' ? 'en' : 'bn';
  const participants = session.participantAgentIds
    .map((id) => db.agents.find((a) => a.id === id))
    .filter((a): a is AgentProfile => Boolean(a));

  const userTurn: ConferenceTurn = {
    id: makeId('cturn'),
    speakerType: 'user',
    agentId: 'user',
    speakerName: db.settings.userName || 'User',
    speakerRole: 'Owner / Executive',
    content: text,
    targetAgentIds: input.targetAgentIds,
    createdAt: new Date().toISOString(),
  };
  session.turns.push(userTurn);

  const recentTranscript = session.turns
    .slice(-10)
    .map((t) => `${t.speakerName}: ${t.content}`)
    .join('\n');

  const boss = participants.find((a) => a.id === 'zara-core') || db.agents[0];
  let targetedSpecialists: AgentProfile[];

  if (Array.isArray(input.targetAgentIds) && input.targetAgentIds.length > 0) {
    targetedSpecialists = participants.filter(
      (a) => a.id !== boss.id && input.targetAgentIds!.includes(a.id),
    );
  } else {
    // Match named agents in message or involve all specialists if addressing the whole room
    const lower = text.toLowerCase();
    const mentioned = participants.filter(
      (a) =>
        a.id !== boss.id &&
        (lower.includes(a.name.toLowerCase()) ||
          lower.includes(a.id.toLowerCase()) ||
          (a.id === 'yt-agent' && /(youtube|yt|ভিডিও|ইউটিউব|থাম্বনেইল)/i.test(text)) ||
          (a.id === 'social-agent' && /(social|facebook|instagram|linkedin|tiktok|discord|telegram|সোশ্যাল|ফেসবুক)/i.test(text))),
    );
    const wantsEveryone = /(all agent|everyone|সকল|সবাই|shokol|sobai|team)/i.test(text);
    targetedSpecialists =
      wantsEveryone || mentioned.length === 0
        ? participants.filter((a) => a.id !== boss.id)
        : mentioned;
  }

  const includeBoss =
    !input.targetAgentIds?.length ||
    input.targetAgentIds.includes(boss.id) ||
    targetedSpecialists.length > 1;

  const newTurns: ConferenceTurn[] = [];

  if (includeBoss) {
    const bossSummary = buildAgentLiveWorkSummary(boss);
    let bossReply =
      lang === 'bn'
        ? `ঠিক আছে, আমি বিষয়টি সমন্বয় করছি।`
        : `Understood, coordinating the team now.`;
    let bossBrain: BrainProviderId | undefined;
    try {
      const out = await completeTextWithFailover({
        systemInstruction:
          `${boss.systemPrompt}\nYou are Boss ZARA moderating a live team conference. NEVER say "নমস্কার". Keep your response focused in 2-3 crisp sentences.`,
        userPrompt: [
          `Language: ${lang === 'bn' ? 'Natural Bengali (বাংলা script)' : 'English'}.`,
          `Live Overview: ${bossSummary}`,
          `Recent Conference Transcript:\n${recentTranscript}`,
          `User just said: "${text}"`,
          `Respond as Boss ZARA directing the team or answering the user.`,
        ].join('\n'),
        preferredBrain: input.preferredBrain,
      });
      if (out.text.trim()) {
        bossReply = out.text.trim();
        bossBrain = out.brainUsed;
      }
    } catch {
      // keep fallback
    }
    const bossTurn: ConferenceTurn = {
      id: makeId('cturn'),
      speakerType: 'boss',
      agentId: boss.id,
      speakerName: `${boss.name} (Boss)`,
      speakerRole: 'Master Orchestrator & Meeting Chair',
      voiceName: boss.voiceName,
      content: bossReply,
      workSummaryUsed: bossSummary,
      brainUsed: bossBrain,
      createdAt: new Date().toISOString(),
    };
    newTurns.push(bossTurn);
  }

  const specialistReplies = await Promise.all(
    targetedSpecialists.map(async (agent): Promise<ConferenceTurn> => {
      const workSummary = buildAgentLiveWorkSummary(agent);
      let reply = defaultAgentFallbackReport(agent, workSummary, lang);
      let brainUsed: BrainProviderId | undefined;
      try {
        const out = await completeTextWithFailover({
          systemInstruction:
            `${agent.systemPrompt}\nYou are speaking in the live Conference Room chaired by Boss ZARA. NEVER say "নমস্কার". Reply concisely (2-3 sentences) from your specialty angle.`,
          userPrompt: [
            `Language: ${lang === 'bn' ? 'Natural Bengali (বাংলা script)' : 'English'}.`,
            `Your Real Live Work Data: ${workSummary}`,
            `Recent Conference Transcript:\n${recentTranscript}`,
            `User just asked: "${text}"`,
            `Respond directly with your update, feedback, or proposal.`,
          ].join('\n'),
          preferredBrain: input.preferredBrain,
        });
        if (out.text.trim()) {
          reply = out.text.trim();
          brainUsed = out.brainUsed;
        }
      } catch {
        // keep fallback
      }
      return {
        id: makeId('cturn'),
        speakerType: 'agent',
        agentId: agent.id,
        speakerName: agent.name,
        speakerRole: agent.role,
        voiceName: agent.voiceName,
        content: reply,
        workSummaryUsed: workSummary,
        brainUsed,
        createdAt: new Date().toISOString(),
      };
    }),
  );

  newTurns.push(...specialistReplies);
  session.turns.push(...newTurns);
  session.updatedAt = new Date().toISOString();
  saveStore();
  return { session, newTurns };
}

export async function assignTaskInConference(
  conferenceId: string,
  input: {
    agentId: string;
    taskTitle: string;
    details?: string;
    runImmediately?: boolean;
    language?: 'bn' | 'en';
    preferredBrain?: BrainProviderId;
  },
): Promise<{
  session: ConferenceSession;
  assignment: ConferenceAssignment;
  newTurns: ConferenceTurn[];
}> {
  const db = getStore();
  const session = getConference(conferenceId);
  if (!session) throw new Error('Conference session not found.');

  const agent = db.agents.find((a) => a.id === input.agentId);
  if (!agent) throw new Error('Target agent not found.');
  if (agent.enabled === false) {
    throw new Error(`${agent.name} is currently paused under ZARA control.`);
  }

  const taskTitle = String(input.taskTitle || '').trim();
  const details = String(input.details || taskTitle).trim();
  if (!taskTitle) throw new Error('Task title is required.');

  const lang: 'bn' | 'en' = input.language === 'en' ? 'en' : db.settings.languageMode === 'en' ? 'en' : 'bn';
  const now = new Date().toISOString();

  // Create real WorkspaceTask so it tracks on the main task board too
  const workspaceTask = {
    id: makeId('task'),
    title: `[${agent.name}] ${taskTitle}`,
    notes: details,
    priority: 'high' as const,
    status: 'todo' as const,
    dueLabel: 'Conference',
    createdAt: now,
  };
  db.tasks.unshift(workspaceTask);

  const assignment: ConferenceAssignment = {
    id: makeId('cassign'),
    agentId: agent.id,
    agentName: agent.name,
    taskTitle,
    details,
    workspaceTaskId: workspaceTask.id,
    status: input.runImmediately ? 'in_progress' : 'assigned',
    createdAt: now,
  };

  const boss = db.agents.find((a) => a.id === 'zara-core') || db.agents[0];
  const bossDirectiveTurn: ConferenceTurn = {
    id: makeId('cturn'),
    speakerType: 'boss',
    agentId: boss.id,
    speakerName: `${boss.name} (Boss)`,
    speakerRole: 'Master Orchestrator',
    voiceName: boss.voiceName,
    assignedTaskTitle: taskTitle,
    content:
      lang === 'bn'
        ? `${agent.name}, তোমাকে নতুন কাজ দেওয়া হলো: "${taskTitle}"। বিস্তারিত: ${details}`
        : `${agent.name}, you are assigned a new task: "${taskTitle}". Details: ${details}`,
    createdAt: now,
  };

  let executionOutput = '';
  let agentAck =
    lang === 'bn'
      ? `বস জারা, কাজটি গ্রহণ করেছি: "${taskTitle}"। আমি এখনই শুরু করছি।`
      : `Accepted, Boss ZARA. Starting "${taskTitle}" now.`;
  let brainUsed: BrainProviderId | undefined;

  if (input.runImmediately) {
    try {
      if (agent.id === 'yt-agent' || agent.toolkits?.includes('yt_studio')) {
        const ytOut = await createYtProjectFromAi({
          topic: `${taskTitle} — ${details}`,
          language: lang,
          preferredBrain: input.preferredBrain,
        });
        executionOutput = `Created YT Studio project "${ytOut.project.storyTitle}" (${ytOut.project.scenes.length} scenes).`;
        brainUsed = ytOut.brainUsed;
        agentAck =
          lang === 'bn'
            ? `কাজ শুরু ও সম্পন্ন করেছি! YT Studio-তে "${ytOut.project.storyTitle}" প্রজেক্ট (${ytOut.project.scenes.length}টি সিন) তৈরি হয়েছে।`
            : `Task completed! Created YT Studio project "${ytOut.project.storyTitle}" with ${ytOut.project.scenes.length} scenes.`;
        assignment.status = 'completed';
      } else if ((agent.id === 'social-agent' || agent.toolkits?.includes('social_media')) && db.socialAccounts.length > 0) {
        const socOut = await generateSocialCampaignWithAi({
          topic: `${taskTitle} — ${details}`,
          language: lang,
          preferredBrain: input.preferredBrain,
        });
        executionOutput = `Drafted Social Campaign for ${socOut.post.variants.length} connected account(s).`;
        brainUsed = socOut.brainUsed;
        agentAck =
          lang === 'bn'
            ? `Social Hub-এ "${taskTitle}"-এর জন্য ${socOut.post.variants.length}টি অ্যাকাউন্টের উপযোগী পোস্ট ড্রাফট তৈরি করেছি।`
            : `Drafted tailored social campaign posts for ${socOut.post.variants.length} connected account(s) in Social Hub.`;
        assignment.status = 'completed';
      } else {
        const out = await completeTextWithFailover({
          systemInstruction: `${agent.systemPrompt}\nYou just received a new task in the conference. Execute it thoroughly or give your immediate action plan in 3-5 clear sentences.`,
          userPrompt: `Language: ${lang === 'bn' ? 'Natural Bengali' : 'English'}.\nAssigned Task: ${taskTitle}\nDetails: ${details}`,
          preferredBrain: input.preferredBrain,
        });
        executionOutput = out.text.trim();
        brainUsed = out.brainUsed;
        agentAck = executionOutput;
        assignment.status = 'completed';
      }
    } catch (err) {
      executionOutput = err instanceof Error ? err.message : 'Execution deferred.';
      assignment.status = 'assigned';
      agentAck =
        lang === 'bn'
          ? `টাস্ক বোর্ডে "${taskTitle}" যুক্ত হয়েছে (${executionOutput})।`
          : `Queued "${taskTitle}" on the task board (${executionOutput}).`;
    }
  }

  assignment.executionOutput = executionOutput || undefined;
  session.assignments.unshift(assignment);

  const agentTurn: ConferenceTurn = {
    id: makeId('cturn'),
    speakerType: 'agent',
    agentId: agent.id,
    speakerName: agent.name,
    speakerRole: agent.role,
    voiceName: agent.voiceName,
    assignedTaskTitle: taskTitle,
    content: agentAck,
    brainUsed,
    createdAt: new Date().toISOString(),
  };

  session.turns.push(bossDirectiveTurn, agentTurn);
  session.updatedAt = new Date().toISOString();
  saveStore();

  return { session, assignment, newTurns: [bossDirectiveTurn, agentTurn] };
}

export function endConferenceSession(conferenceId: string): ConferenceSession | null {
  const session = getConference(conferenceId);
  if (!session) return null;
  session.status = 'ended';
  session.updatedAt = new Date().toISOString();
  saveStore();
  return session;
}
