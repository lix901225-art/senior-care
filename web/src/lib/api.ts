import type {
  User, Activity, ActivitiesResponse, TransitResult, Weather, CheckinResult,
  ActivityVenue, RegistrationsResponse, ActivityComment, UserProfile, MyActivitiesResponse,
  VenueWithActivities,
} from '../types';

const BASE = '/api';

function getToken(): string | null {
  return localStorage.getItem('bc_token');
}

async function doFetch<T>(_method: string, url: string, options: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (res.status === 401) {
    localStorage.removeItem('bc_token');
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }
  if (!res.ok) {
    let message = `API ${res.status}`;
    try {
      const body = await res.json();
      if (body.message) message = typeof body.message === 'string' ? body.message : JSON.stringify(body.message);
    } catch {
      // no json body
    }
    throw new Error(message);
  }
  return res.json();
}

async function apiFetch<T>(method: string, path: string, body?: unknown, extraParams?: Record<string, string>): Promise<T> {
  const params = new URLSearchParams(extraParams || {});
  const token = getToken();
  if (token) params.set('token', token);

  const qs = params.toString();
  const url = qs ? `${BASE}${path}?${qs}` : `${BASE}${path}`;

  const options: RequestInit = { method };
  if (body) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }

  try {
    return await doFetch<T>(method, url, options);
  } catch (err) {
    // Retry once after 2 seconds for network errors (not auth errors)
    if (err instanceof TypeError || (err instanceof Error && !err.message.includes('Unauthorized'))) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return doFetch<T>(method, url, options);
    }
    throw err;
  }
}

// In-memory cache for GET requests
const apiCache = new Map<string, { data: unknown; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

async function cachedFetch<T>(method: string, path: string, body?: unknown, extraParams?: Record<string, string>): Promise<T> {
  if (method === 'GET') {
    const cacheKey = path + JSON.stringify(extraParams || {});
    const cached = apiCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return cached.data as T;
    }
    const result = await apiFetch<T>(method, path, body, extraParams);
    apiCache.set(cacheKey, { data: result, timestamp: Date.now() });
    return result;
  }
  return apiFetch<T>(method, path, body, extraParams);
}

export function invalidateCache(pathPrefix?: string) {
  if (pathPrefix) {
    for (const key of apiCache.keys()) {
      if (key.startsWith(pathPrefix)) apiCache.delete(key);
    }
  } else {
    apiCache.clear();
  }
}

// Auth
export function sendCode(phone: string) {
  return apiFetch<{ success: boolean }>('POST', '/auth/send-code', { phone });
}

export async function verifyCode(phone: string, code: string) {
  const result = await apiFetch<{ token: string; user: User }>('POST', '/auth/verify-code', { phone, code });
  localStorage.setItem('bc_token', result.token);
  return result;
}

export function getMe() {
  return apiFetch<User>('GET', '/auth/me');
}

export function updateMe(data: Partial<Pick<User, 'language' | 'region' | 'homeAddress' | 'homeLatitude' | 'homeLongitude' | 'nickname' | 'emergencyName' | 'emergencyPhone' | 'safetyAlertEnabled'>>) {
  return apiFetch<User>('PUT', '/auth/me', data);
}

// Checkin
export function checkin() {
  return apiFetch<CheckinResult>('POST', '/checkin');
}

export function getCheckinHistory(days: number = 30) {
  return apiFetch<{ dates: string[] }>('GET', '/checkin/history', undefined, { days: String(days) });
}

// Activities
export function getActivities(params: Record<string, string>) {
  return cachedFetch<ActivitiesResponse>('GET', '/activities', undefined, params);
}

export function getActivity(id: string) {
  return apiFetch<Activity>('GET', `/activities/${id}`);
}

export function getTransit(id: string, fromLat: number, fromLng: number) {
  return apiFetch<TransitResult>('GET', `/activities/${id}/transit`, undefined, {
    fromLat: String(fromLat),
    fromLng: String(fromLng),
  });
}

export function reportActivity(id: string, reason?: string) {
  return apiFetch<{ success: boolean; reportCount: number }>('POST', `/activities/${id}/report`, reason ? { reason } : undefined);
}

export function getCategories() {
  return apiFetch<string[]>('GET', '/activities/categories');
}

export function createActivity(data: {
  category: string;
  title: string;
  titleZh?: string;
  description?: string;
  descriptionZh?: string;
  startTime: string;
  endTime?: string;
  venueId?: string;
  customAddress?: string;
  customLatitude?: number;
  customLongitude?: number;
  maxParticipants?: number;
  requiresRegistration: boolean;
  isFree: boolean;
  price?: number;
  defaultImageKey?: string;
  languages?: string[];
}) {
  return apiFetch<Activity>('POST', '/activities', data);
}

// Registration (报名)
export function registerActivity(id: string) {
  return apiFetch<{ success: boolean; registrationCount: number }>('POST', `/activities/${id}/register`);
}

export function unregisterActivity(id: string) {
  return apiFetch<{ success: boolean; registrationCount: number }>('DELETE', `/activities/${id}/register`);
}

export function getRegistrations(id: string) {
  return apiFetch<RegistrationsResponse>('GET', `/activities/${id}/registrations`);
}

// Comments (评论)
export function addComment(id: string, content: string) {
  return apiFetch<ActivityComment>('POST', `/activities/${id}/comments`, { content });
}

export function getComments(id: string) {
  return apiFetch<ActivityComment[]>('GET', `/activities/${id}/comments`);
}

// Feedback (反馈)
export function submitFeedback(id: string, mood: 'happy' | 'ok' | 'sad') {
  return apiFetch<{ success: boolean; mood: string }>('POST', `/activities/${id}/feedback`, { mood });
}

// Check-in 打卡
export function checkinActivity(id: string) {
  return apiFetch<{ checkedIn?: boolean; alreadyCheckedIn?: boolean; pointsEarned?: number; totalPoints?: number }>('POST', `/activities/${id}/checkin`);
}

// My activities
export function getMyActivities() {
  return apiFetch<MyActivitiesResponse>('GET', '/activities/my-activities');
}

// Weather
export function getWeather(lat: number, lng: number) {
  return cachedFetch<Weather>('GET', '/weather', undefined, { lat: String(lat), lng: String(lng) });
}

// Venues
export function getVenues() {
  return cachedFetch<ActivityVenue[]>('GET', '/venues');
}

// Geocoding
export function geocodeAddress(address: string) {
  return apiFetch<{ lat: number; lng: number; formattedAddress: string }>('GET', '/geocode', undefined, { address });
}

// Home directions
export function getHomeDirections(fromLat: number, fromLng: number, toLat: number, toLng: number) {
  return apiFetch<TransitResult>('GET', '/directions/home', undefined, {
    fromLat: String(fromLat),
    fromLng: String(fromLng),
    toLat: String(toLat),
    toLng: String(toLng),
  });
}

// Translation
export function translateText(text: string, from: string, to: string) {
  return apiFetch<{ translation: string }>('POST', '/translate', { text, from, to });
}

// Grouped by venue (for Nearby page)
export function getGroupedByVenue(params: Record<string, string>) {
  return cachedFetch<VenueWithActivities[]>('GET', '/activities/grouped-by-venue', undefined, params);
}

// Recommendations
export function getRecommended(lat?: number, lng?: number, language?: string) {
  const params: Record<string, string> = {};
  if (lat) params.lat = String(lat);
  if (lng) params.lng = String(lng);
  if (language) params.language = language;
  return cachedFetch<Activity[]>('GET', '/activities/recommended', undefined, params);
}

// Participation
export function joinActivity(id: string) {
  return apiFetch<{ joined: boolean; pointsEarned: number; totalPoints: number }>('POST', `/activities/${id}/join`);
}

export function getMyStats() {
  return apiFetch<{
    monthlyActivities: number;
    monthlyDistance: number;
    monthlyCheckins: number;
    totalPoints: number;
    recentActivities: { activityId: string; title: string; joinedAt: string }[];
  }>('GET', '/activities/my-stats');
}

// Leaderboard
export function getLeaderboard(region?: string) {
  const params: Record<string, string> = {};
  if (region) params.region = region;
  return cachedFetch<{
    leaderboard: { rank: number; region: string; points: number; streak: number; label: string; weeklyPoints: number }[];
    userRank: number;
    userPoints: number;
  }>('GET', '/leaderboard', undefined, params);
}

// SOS / Safety
export function sendSos(lat: number, lng: number, venueName?: string) {
  return apiFetch<{
    success: boolean;
    message: string;
    mapLink?: string;
    emergencyPhone?: string;
    emergencyName?: string;
  }>('POST', '/safety/sos', { lat, lng, venueName });
}

export function safetyArrived() {
  return apiFetch<{ success: boolean }>('POST', '/safety/arrived');
}

// Chat
export function getChatHistory(room: string, limit = 50) {
  return apiFetch<{ id: string; nickname: string; message: string; createdAt: string }[]>('GET', '/chat/history', undefined, { room, limit: String(limit) });
}
export function getChatRooms() {
  return cachedFetch<{ room: string; onlineCount: number }[]>('GET', '/chat/rooms');
}

// Family
export function generateFamilyCode() {
  return apiFetch<{ code: string }>('POST', '/family/generate-code');
}
export function bindFamily(data: { code: string; familyPhone: string; familyName?: string }) {
  return apiFetch<{ success: boolean }>('POST', '/family/bind', data);
}
export function getFamilySenior(phone: string) {
  return apiFetch<any>('GET', '/family/senior', undefined, { phone });
}

// User social (follow/unfollow)
export function followUser(userId: string) {
  return apiFetch<{ success: boolean; following: boolean }>('POST', `/users/${userId}/follow`);
}

export function unfollowUser(userId: string) {
  return apiFetch<{ success: boolean; following: boolean }>('DELETE', `/users/${userId}/follow`);
}

export function getUserProfile(userId: string) {
  return apiFetch<UserProfile>('GET', `/users/${userId}/profile`);
}

export function getMyFollowing() {
  return apiFetch<{ id: string; nickname: string; activitiesCreated: number }[]>('GET', '/users/me/following');
}

// Admin
export function adminGetStats(pwd: string) {
  return apiFetch<any>('GET', '/admin/stats', undefined, { pwd });
}
export function adminGetActivities(pwd: string, page = 1, reported = false) {
  return apiFetch<any>('GET', '/admin/activities', undefined, { pwd, page: String(page), reported: String(reported) });
}
export function adminUpdateActivity(pwd: string, id: string, data: { isActive: boolean }) {
  return apiFetch<any>('PATCH', `/admin/activities/${id}`, data, { pwd });
}
export function adminGetVenues(pwd: string, lowQuality = false) {
  return apiFetch<any>('GET', '/admin/venues', undefined, { pwd, lowQuality: String(lowQuality) });
}

// Re-export for convenience
export { type Activity, type User, type ActivitiesResponse };
