import { supabase } from './supabase';
import { exportAllData, importAllData, resetAllData } from '../db';
import type { ExportPayload } from '../types';

const ACTIVE_ACCOUNT_KEY = 'pookalories.active-account-id';
let operationQueue: Promise<void> = Promise.resolve();

function enqueue(operation: () => Promise<void>): Promise<void> {
  const next = operationQueue.catch(() => undefined).then(operation);
  operationQueue = next.catch(() => undefined);
  return next;
}

function getActiveAccountId(): string | null {
  try { return localStorage.getItem(ACTIVE_ACCOUNT_KEY); }
  catch { return null; }
}

function setActiveAccountId(userId: string): void {
  try { localStorage.setItem(ACTIVE_ACCOUNT_KEY, userId); }
  catch { /* Cloud remains usable when browser storage is restricted. */ }
}

async function getCurrentUserId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user?.id ?? null;
}

function announceImport(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('pookalories:data-imported'));
}

async function restoreCurrentAccount(): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const user = authData.session?.user;
  if (!user) return;

  const previousAccountId = getActiveAccountId();
  const { data: cloud, error } = await supabase
    .from('user_data')
    .select('payload,updated_at')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (await getCurrentUserId() !== user.id) return;

  if (cloud?.payload) {
    await importAllData(cloud.payload as ExportPayload);
    if (await getCurrentUserId() !== user.id) return;
    announceImport();
  } else {
    if (previousAccountId && previousAccountId !== user.id) {
      await resetAllData();
      announceImport();
    }
    const local = await exportAllData();
    if (await getCurrentUserId() !== user.id) return;
    const { error: saveError } = await supabase.from('user_data').upsert({
      user_id: user.id,
      payload: local,
      schema_version: 3,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (saveError) throw saveError;
  }

  if (await getCurrentUserId() === user.id) setActiveAccountId(user.id);
}

async function saveCurrentAccount(): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const user = authData.session?.user;
  if (!user) return;

  if (getActiveAccountId() !== user.id) {
    await restoreCurrentAccount();
    const currentId = await getCurrentUserId();
    if (!currentId || currentId !== user.id || getActiveAccountId() !== user.id) return;
  }

  const payload = await exportAllData();
  if (await getCurrentUserId() !== user.id) return;
  const { error } = await supabase.from('user_data').upsert({
    user_id: user.id,
    payload,
    schema_version: 3,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });
  if (error) throw error;
  setActiveAccountId(user.id);
}

export function restorePookaloriesAccount(): Promise<void> {
  return enqueue(restoreCurrentAccount);
}

export function syncPookalories(): Promise<void> {
  return enqueue(saveCurrentAccount);
}

export function clearLocalPookaloriesAccount(): Promise<void> {
  return enqueue(async () => {
    await resetAllData();
    announceImport();
  });
}
