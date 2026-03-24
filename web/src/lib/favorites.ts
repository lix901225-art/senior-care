const STORAGE_KEY = 'bc_favorites';
const RECENT_KEY = 'bc_recent_activities';

export function getFavorites(): string[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
}
export function toggleFavorite(id: string): boolean {
  const favs = getFavorites();
  const isFav = favs.includes(id);
  const updated = isFav ? favs.filter(f => f !== id) : [...favs, id];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return !isFav;
}
export function isFavorite(id: string): boolean {
  return getFavorites().includes(id);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function addRecentActivity(activity: any) {
  try {
    const recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updated = [activity, ...recent.filter((a: any) => a.id !== activity.id)].slice(0, 5);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch { /* ignore */ }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getRecentActivities(): any[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
}
