const API_BASE_KEY = 'pookalories-api-base-url';
export function getApiBaseUrl(): string {
  try { const saved = localStorage.getItem(API_BASE_KEY)?.trim(); if (saved) return saved.replace(/\/+$/, ''); } catch { /* restricted storage */ }
  return (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
}
export function setApiBaseUrl(value: string): void {
  const normalized = value.trim().replace(/\/+$/, '');
  if (normalized) localStorage.setItem(API_BASE_KEY, normalized); else localStorage.removeItem(API_BASE_KEY);
}
export function apiUrl(path: string): string { const base = getApiBaseUrl(); return `${base}${path.startsWith('/') ? path : `/${path}`}`; }
