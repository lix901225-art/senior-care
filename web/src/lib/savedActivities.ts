const KEY = 'bc_my_activities';

export interface SavedActivity {
  id: string;
  title: string;
  titleZh?: string;
  category: string;
  startTime: string;
  isFree: boolean;
  price?: number | null;
  venueName?: string;
  venueNameZh?: string;
  savedAt: string;
}

export function getSavedActivities(): SavedActivity[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

export function isSaved(id: string): boolean {
  return getSavedActivities().some((a) => a.id === id);
}

export function saveActivity(activity: SavedActivity): void {
  const list = getSavedActivities().filter((a) => a.id !== activity.id);
  localStorage.setItem(KEY, JSON.stringify([activity, ...list]));
}

export function unsaveActivity(id: string): void {
  const list = getSavedActivities().filter((a) => a.id !== id);
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function toggleSaved(activity: SavedActivity): boolean {
  if (isSaved(activity.id)) {
    unsaveActivity(activity.id);
    return false;
  }
  saveActivity({ ...activity, savedAt: new Date().toISOString() });
  return true;
}
