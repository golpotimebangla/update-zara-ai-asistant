import os from 'node:os';
import { getStore } from '../store.js';
import { getBrainProvidersInfo } from './brainManager.js';
import { getConnectedDevices } from './remoteHub.js';
import type { SystemReadinessCheckItem, SystemReadinessReport } from '../../src/types.js';

export function runLiveSystemReadinessCheck(): SystemReadinessReport {
  const db = getStore();
  const brains = getBrainProvidersInfo();
  const readyBrains = brains.filter((b) => b.status === 'ready');
  const primaryInfo = brains.find((b) => b.id === db.settings.primaryBrain);
  const primaryReady = primaryInfo?.status === 'ready';

  const totalRamGb = Number((os.totalmem() / 1024 / 1024 / 1024).toFixed(1));
  const freeRamGb = Number((os.freemem() / 1024 / 1024 / 1024).toFixed(1));
  const ramOk = freeRamGb >= 0.25;

  const activeAgents = db.agents.filter((a) => a.enabled !== false).length;
  const openTasks = db.tasks.filter((t) => t.status === 'todo').length;
  const connectedDevices = getConnectedDevices().length;
  const pcEnabled = Boolean(db.pcControl?.permissions?.pcControlEnabled);
  const isWindows = process.platform === 'win32';

  const brainOk = readyBrains.length > 0;
  const agentsOk = activeAgents > 0;

  const checks: SystemReadinessCheckItem[] = [
    {
      id: 'ai_brain',
      labelBn: 'AI ব্রেইন ইঞ্জিন',
      labelEn: 'AI Brain Engine',
      ok: brainOk,
      detailBn: brainOk
        ? `${readyBrains.length}টি ব্রেইন প্রস্তুত (প্রাইমারি: ${primaryInfo?.name || db.settings.primaryBrain}${primaryReady ? '' : ', ব্যাকআপ সক্রিয়'})`
        : 'কোনো AI ব্রেইন API কী কনফিগার করা নেই',
      detailEn: brainOk
        ? `${readyBrains.length} brain(s) ready (Primary: ${primaryInfo?.name || db.settings.primaryBrain})`
        : 'No AI brain API key configured yet',
    },
    {
      id: 'host_resources',
      labelBn: 'হোস্ট সিস্টেম ও র‍্যাম',
      labelEn: 'Host Resources',
      ok: ramOk,
      detailBn: `${isWindows ? 'Windows PC' : os.platform()} (${os.hostname()}) · ফ্রি র‍্যাম ${freeRamGb}/${totalRamGb} GB`,
      detailEn: `${isWindows ? 'Windows PC' : os.platform()} (${os.hostname()}) · ${freeRamGb}/${totalRamGb} GB RAM free`,
    },
    {
      id: 'agents_memory',
      labelBn: 'এজেন্ট ফ্লিট ও মেমোরি',
      labelEn: 'Agents & Memory',
      ok: agentsOk,
      detailBn: `${activeAgents}টি এজেন্ট সক্রিয় · ${db.memories.length}টি মেমোরি · ${openTasks}টি বাকি কাজ`,
      detailEn: `${activeAgents} active agents · ${db.memories.length} memories · ${openTasks} open tasks`,
    },
    {
      id: 'pc_control',
      labelBn: 'ডাইরেক্ট পিসি ও ডিভাইস লিংক',
      labelEn: 'PC & Device Bridge',
      ok: pcEnabled,
      detailBn: pcEnabled
        ? `পিসি কন্ট্রোল চালু · ${connectedDevices}টি সংযুক্ত ডিভাইস সেশন`
        : 'পিসি কন্ট্রোল বন্ধ আছে',
      detailEn: pcEnabled
        ? `Direct PC control active · ${connectedDevices} live device session(s)`
        : 'Direct PC control is disabled',
    },
  ];

  const readyForWork = brainOk && ramOk && agentsOk;

  const summaryBn = readyForWork
    ? `সিস্টেম চেক সম্পন্ন — AI ব্রেইন, হোস্ট মেমোরি (${freeRamGb} GB ফ্রি) ও সব ${activeAgents}টি এজেন্ট কাজের জন্য সম্পূর্ণ প্রস্তুত।`
    : `সিস্টেম চেক সম্পন্ন — হোস্ট পিসি ও ${activeAgents}টি এজেন্ট চালু আছে, তবে কাজ শুরু করতে সেটিংস থেকে একটি AI ব্রেইন API কী যোগ করা প্রয়োজন।`;

  const summaryEn = readyForWork
    ? `System check passed — AI brain, host memory (${freeRamGb} GB free), and all ${activeAgents} agents are ready for work.`
    : `System check complete — host and ${activeAgents} agents are online, but an AI brain API key is needed in Settings to begin.`;

  return {
    readyForWork,
    checkedAt: new Date().toISOString(),
    summaryBn,
    summaryEn,
    checks,
    metrics: {
      readyBrains: readyBrains.length,
      totalBrains: brains.length,
      primaryBrain: primaryInfo?.name || db.settings.primaryBrain,
      activeAgents,
      freeRamGb,
      totalRamGb,
      connectedDevices,
    },
  };
}
