import { Router } from 'express';
import { addKey, listServices, removeKey, setBaseUrl } from '../services/secretsVault.js';
import { getBrainProvidersInfo, isExternalBrainId } from '../services/brainManager.js';
import { getStore, saveStore } from '../store.js';

export const brainKeysRouter = Router();

const fail = (res: import('express').Response, err: unknown) =>
  res.status(400).json({ error: err instanceof Error ? err.message : 'Request failed.' });

function clearBrainAuthFlag(id: string, addedOrChanged: boolean): void {
  if (id !== 'gemini' && !isExternalBrainId(id)) return;
  const db = getStore();
  if (!db.brains[id]) return;
  db.brains[id].authInvalid = false;
  if (addedOrChanged) {
    db.brains[id].enabled = true;
  } else {
    db.brains[id].lastVerifiedAt = undefined;
  }
  saveStore();
}

brainKeysRouter.get('/', (_req, res) => {
  res.json({ services: listServices(), brains: getBrainProvidersInfo() });
});

brainKeysRouter.post('/:id', (req, res) => {
  try {
    const id = String(req.params.id);
    const baseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined;
    addKey(id, String(req.body?.key ?? ''), baseUrl);
    clearBrainAuthFlag(id, true);
    res.json({ services: listServices(), brains: getBrainProvidersInfo() });
  } catch (err) {
    fail(res, err);
  }
});

brainKeysRouter.delete('/:id/:keyId', (req, res) => {
  try {
    const id = String(req.params.id);
    removeKey(id, String(req.params.keyId));
    clearBrainAuthFlag(id, false);
    res.json({ services: listServices(), brains: getBrainProvidersInfo() });
  } catch (err) {
    fail(res, err);
  }
});

brainKeysRouter.put('/:id/base-url', (req, res) => {
  try {
    const id = String(req.params.id);
    setBaseUrl(id, String(req.body?.baseUrl ?? ''));
    clearBrainAuthFlag(id, true);
    res.json({ services: listServices(), brains: getBrainProvidersInfo() });
  } catch (err) {
    fail(res, err);
  }
});
