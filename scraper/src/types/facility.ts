export type ServiceType =
  | 'ASSISTED_LIVING'
  | 'LONG_TERM_CARE'
  | 'INDEPENDENT_LIVING'
  | 'MEMORY_CARE'
  | 'ADULT_DAY_PROGRAM';

export interface RawFacility {
  name: string;
  address?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  email?: string;
  website?: string;

  licenceNumber?: string;
  licenceStatus?: string;
  serviceType?: ServiceType;
  bedCount?: number;

  googlePlaceId?: string;
  googleMapsUrl?: string;
  googleRating?: number;
  googleReviewCount?: number;
  googlePhotos?: string[];
  openingHours?: string[];

  priceRangeMin?: number;
  priceRangeMax?: number;

  chineseServices?: boolean;
  mandarinSpeaking?: boolean;
  cantoneseSpeaking?: boolean;
  chineseMeals?: boolean;

  source: string;
  rawData?: Record<string, unknown>;
}

export interface WebsiteExtraction {
  servicesOffered?: string[];
  priceRange?: string;
  priceMin?: number;
  priceMax?: number;
  languagesSpoken?: string[];
  chineseServices?: boolean;
  chineseMeals?: boolean;
  waitlistInfo?: string;
  contactEmails?: string[];
  uniqueSellingPoints?: string[];
  staffQualifications?: string;
  admissionRequirements?: string;
}

export interface ReviewSummary {
  praised: string[];
  complained: string[];
  sentimentScore: number; // -1 to 1
  culturalMentions?: string[];
}

export interface ScraperResult {
  source: string;
  facilities: RawFacility[];
  errors: string[];
  duration: number;
}
