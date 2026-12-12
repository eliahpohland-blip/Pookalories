import { supabase } from './supabase';
import { getAiApiKey, setAiApiKey } from './api';

const TABLE = 'pookalories_account_settings';
const LOCAL_KEY_ACCOUNT = 'pookalories.gemini-key-account-id';
const ACTIVE_ACCOUNT = 'pookalories.active-account-id';

export type PookaloriesAccountSettings = {
  userId: string;
  hasGeminiKey: boolean;
  tutorialCompleted: boolean;
};

function readStorage(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* The account table remains the source of truth. */ }
}

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const userId = data.session?.user?.id;
  if (!userId) throw new Error('Bitte melde dich zuerst bei deinem Pookalories-Konto an.');
  return userId;
}

async function updateOrInsert(userId: string, patch: Record<string, unknown>): Promise<void> {
  const values = { ...patch, updated_at: new Date().toISOString() };
  const { data, error } = await supabase
    .from(TABLE)
    .update(values)
    .eq('user_id', userId)
    .select('user_id')
    .maybeSingle();
  if (error) throw error;
  if (data) return;

  const { error: insertError } = await supabase
    .from(TABLE)
    .insert({ user_id: userId, tutorial_completed: false, ...values });
  if (!insertError) return;
  if (insertError.code !== '23505') throw insertError;

  const { error: retryError } = await supabase
    .from(TABLE)
    .update(values)
    .eq('user_id', userId);
  if (retryError) throw retryError;
}

export async function restorePookaloriesAccountSettings(): Promise<PookaloriesAccountSettings | null> {
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const userId = authData.session?.user?.id;
  if (!userId) return null;

  const { data: cloud, error } = await supabase
    .from(TABLE)
    .select('gemini_api_key,tutorial_completed')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;

  const localKey = getAiApiKey();
  const localOwner = readStorage(LOCAL_KEY_ACCOUNT);
  const previousAccount = readStorage(ACTIVE_ACCOUNT);
  const localBelongsToUser = Boolean(localKey) && (
    localOwner === userId || (!localOwner && previousAccount === userId)
  );

  if (cloud) {
    let effectiveKey = typeof cloud.gemini_api_key === 'string' ? cloud.gemini_api_key.trim() : '';
    if (effectiveKey) {
      setAiApiKey(effectiveKey);
      writeStorage(LOCAL_KEY_ACCOUNT, userId);
    } else if (localBelongsToUser) {
      effectiveKey = localKey;
      await updateOrInsert(userId, { gemini_api_key: effectiveKey });
      writeStorage(LOCAL_KEY_ACCOUNT, userId);
    } else {
      setAiApiKey('');
      writeStorage(LOCAL_KEY_ACCOUNT, '');
    }

    return {
      userId,
      hasGeminiKey: Boolean(effectiveKey),
      tutorialCompleted: cloud.tutorial_completed === true,
    };
  }

  const initialKey = localBelongsToUser ? localKey : '';
  await updateOrInsert(userId, {
    gemini_api_key: initialKey || null,
    tutorial_completed: false,
  });
  setAiApiKey(initialKey);
  writeStorage(LOCAL_KEY_ACCOUNT, initialKey ? userId : '');
  return { userId, hasGeminiKey: Boolean(initialKey), tutorialCompleted: false };
}

export async function savePookaloriesGeminiKey(value: string): Promise<void> {
  const key = value.trim();
  setAiApiKey(key);
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const userId = authData.session?.user?.id;
  if (!userId) {
    writeStorage(LOCAL_KEY_ACCOUNT, '');
    return;
  }

  writeStorage(LOCAL_KEY_ACCOUNT, userId);
  await updateOrInsert(userId, { gemini_api_key: key || null });
}

export async function markPookaloriesTutorialCompleted(): Promise<void> {
  const userId = await currentUserId();
  await updateOrInsert(userId, { tutorial_completed: true });
}

export function clearLocalPookaloriesGeminiKey(): void {
  setAiApiKey('');
  writeStorage(LOCAL_KEY_ACCOUNT, '');
}
