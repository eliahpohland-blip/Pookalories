import type { CommunityState } from '../types';

const COMMUNITY_STORAGE_KEY = 'pookalories.community.v1';

export const defaultCommunityState = (): CommunityState => ({
  coins: 0,
  xp: 0,
  ownedItems: [],
  equippedItem: '',
  equippedItems: {},
  dailyScores: {},
  actions: {},
});

export function getCommunityState(): CommunityState {
  try {
    const raw = localStorage.getItem(COMMUNITY_STORAGE_KEY);
    if (!raw) return defaultCommunityState();
    const value = JSON.parse(raw) as Partial<CommunityState>;
    return {
      coins: Math.max(0, Math.round(Number(value.coins) || 0)),
      xp: Math.max(0, Math.round(Number(value.xp) || 0)),
      ownedItems: Array.isArray(value.ownedItems) ? value.ownedItems.filter(item => typeof item === 'string').slice(0, 60) : [],
      equippedItem: typeof value.equippedItem === 'string' ? value.equippedItem : '',
      equippedItems: value.equippedItems && typeof value.equippedItems === 'object'
        ? value.equippedItems
        : value.equippedItem
          ? (value.equippedItem === 'rainbow-scarf' ? { outfit: value.equippedItem } : { head: value.equippedItem })
          : {},
      dailyScores: value.dailyScores && typeof value.dailyScores === 'object' ? value.dailyScores : {},
      actions: value.actions && typeof value.actions === 'object' ? value.actions : {},
    };
  } catch {
    return defaultCommunityState();
  }
}

export function saveCommunityState(state: CommunityState, announceChange = true): void {
  try { localStorage.setItem(COMMUNITY_STORAGE_KEY, JSON.stringify(state)); } catch { /* local session remains usable */ }
  if (announceChange && typeof window !== 'undefined') window.dispatchEvent(new Event('pookalories:data-changed'));
}

export function markCommunityAction(date: string, action: string): void {
  const current = getCommunityState();
  const actions = current.actions[date] ?? [];
  if (actions.includes(action)) return;
  saveCommunityState({ ...current, actions: { ...current.actions, [date]: [...actions, action].slice(0, 30) } });
}

export function resetCommunityState(): void {
  try { localStorage.removeItem(COMMUNITY_STORAGE_KEY); } catch { /* ignore restricted storage */ }
}
