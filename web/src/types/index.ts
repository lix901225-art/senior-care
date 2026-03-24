export interface User {
  id: string;
  phone: string;
  language: string;
  region: string | null;
  homeAddress: string | null;
  homeLatitude: number | null;
  homeLongitude: number | null;
  points: number;
  streak: number;
  lastCheckinAt: string | null;
  nickname?: string | null;
  familyCode?: string | null;
  emergencyPhone?: string | null;
  emergencyName?: string | null;
  safetyAlertEnabled?: boolean;
}

export interface Activity {
  id: string;
  title: string;
  titleZh: string | null;
  description: string | null;
  descriptionZh: string | null;
  category: string;
  startTime: string;
  endTime: string | null;
  isRecurring: boolean;
  recurringType: string | null;
  recurringDays: string[];
  languages: string[];
  isFree: boolean;
  price: number | null;
  priceNote: string | null;
  registrationType: 'NOT_REQUIRED' | 'PHONE' | 'ONLINE' | 'IN_PERSON';
  registrationUrl: string | null;
  registrationPhone: string | null;
  registrationScriptZh: string | null;
  sourceUrl: string | null;
  sourceName: string | null;
  lastVerifiedAt: string;
  venue: ActivityVenue | null;
  distance?: number;
  estimatedWalkMinutes?: number;
  titleYue?: string | null;
  titlePa?: string | null;
  titleKo?: string | null;
  titleTl?: string | null;
  titleVi?: string | null;
  descriptionYue?: string | null;
  descriptionPa?: string | null;
  descriptionKo?: string | null;
  descriptionTl?: string | null;
  descriptionVi?: string | null;
  // User-created activity fields
  isUserCreated?: boolean;
  createdByUserId?: string | null;
  maxParticipants?: number | null;
  requiresRegistration?: boolean;
  defaultImageKey?: string | null;
  customAddress?: string | null;
  customLatitude?: number | null;
  customLongitude?: number | null;
  registrationCount?: number;
  commentCount?: number;
  createdBy?: { id: string; nickname: string | null; _count?: { createdActivities: number } } | null;
}

export interface ActivityVenue {
  id: string;
  name: string;
  nameZh: string | null;
  address: string;
  region: string;
  latitude: number;
  longitude: number;
  phone: string | null;
  website: string | null;
  languages: string[];
  isAccessible: boolean;
  hasParking: boolean;
  nearestBusRoutes: string[];
  googleRating?: number | null;
  googleReviewCount?: number | null;
  openingHours?: string[];
  photoUrl?: string | null;
}

export interface TransitResult {
  walking: { duration: string; distance: string; steps: TransitStep[] };
  transit: { duration: string; distance: string; lines: string[]; steps: TransitStep[] };
  driving: { duration: string; distance: string; parking?: string; steps: TransitStep[] };
}

export interface TransitStep {
  mode: string;
  instruction: string;
  duration: string;
  distance: string;
  busLine?: string;
  stopCount?: number;
}

export interface Weather {
  temp: number;
  condition: string;
  description: string;
  icon: string;
  recommendation: 'outdoor' | 'indoor';
  activityCount?: number;
}

export interface CheckinResult {
  checkedIn: boolean;
  alreadyCheckedIn?: boolean;
  pointsEarned: number;
  totalPoints: number;
  streak: number;
}

export interface VenueWithActivities {
  venue: ActivityVenue;
  activities: Activity[];
  distance?: number;
  estimatedWalkMinutes?: number;
}

export interface ActivitiesResponse {
  data: Activity[];
  meta: {
    total: number;
    page: number;
    limit: number;
    hasMore: boolean;
  };
}

export interface ActivityRegistration {
  userId: string;
  nickname: string;
  phone?: string;
  joinedAt: string;
}

export interface RegistrationsResponse {
  registrations: ActivityRegistration[];
  count: number;
  maxParticipants: number | null;
  isFull: boolean;
  isRegistered: boolean;
  isOwner: boolean;
}

export interface ActivityComment {
  id: string;
  userId: string;
  nickname: string;
  content: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  nickname: string;
  activitiesCreated: number;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
}

export interface MyActivitiesResponse {
  created: Activity[];
  registered: (Activity & { registeredAt: string })[];
}
