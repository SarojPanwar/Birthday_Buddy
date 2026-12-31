import type { CardScene } from './cardScene.ts';

export type RelationshipType =
  | 'Family'
  | 'Mother'
  | 'Father'
  | 'Brother'
  | 'Sister'
  | 'Partner'
  | 'Friend'
  | 'Colleague'
  | 'Mentor'
  | 'Neighbor'
  | 'Other';

export const RELATIONSHIP_OPTIONS: RelationshipType[] = [
  'Family',
  'Mother',
  'Father',
  'Brother',
  'Sister',
  'Partner',
  'Friend',
  'Colleague',
  'Mentor',
  'Neighbor',
  'Other',
];

export type WishTone = 'emotional' | 'funny' | 'formal' | 'short';
export type WishLanguage = 'English' | 'Hindi';

export type CardCategory =
  | 'Friends'
  | 'Family'
  | 'Parents'
  | 'Siblings'
  | 'Romantic'
  | 'Funny'
  | 'Minimalist'
  | 'Professional'
  | 'Kids';

export const CARD_CATEGORIES: CardCategory[] = [
  'Friends',
  'Family',
  'Parents',
  'Siblings',
  'Romantic',
  'Funny',
  'Minimalist',
  'Professional',
  'Kids',
];

export type SurpriseType =
  | 'cake_reminder'
  | 'gift_reminder'
  | 'scheduled_wish'
  | 'whatsapp_reminder';

export const SURPRISE_TYPE_LABELS: Record<SurpriseType, string> = {
  cake_reminder: 'Reminder to Order Cake',
  gift_reminder: 'Reminder to Buy Gift',
  scheduled_wish: 'Scheduled Wish Reminder',
  whatsapp_reminder: 'WhatsApp Message Reminder',
};

export type GiftOrderEmailType =
  | 'order_confirmation'
  | 'payment_receipt'
  | 'cancellation_refund'
  | 'delivery_status'
  | 'purchase_summary';

export interface UserProfile {
  id: number;
  email: string;
  displayName: string;
  defaultTimezone: string;
  createdAt: string;
}

export interface BirthdayComputed {
  nextBirthdayDate: string; // YYYY-MM-DD in user's timezone
  daysUntil: number;
  isToday: boolean;
  isUpcomingSoon: boolean; // within 30 days (including today)
  isLeapDayBirthday: boolean;
  observedMonth: number;
  observedDay: number;
  turningAge: number | null;
  targetYear: number;
  formattedDate: string; // e.g., "Feb 29" or "May 14, 1994"
  formattedNextDate: string; // e.g., "Sun, May 14, 2027"
}

export interface ReminderDTO {
  id: number;
  birthdayId: number;
  personName?: string;
  relationship?: string;
  birthMonth?: number;
  birthDay?: number;
  daysBefore: number;
  notifyTime: string; // HH:mm
  timezone: string;
  customMessage: string;
  isPaused: boolean;
  nextRunAt: string | null;
  lastSentYear: number | null;
  failedAttempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface BirthdayDTO extends BirthdayComputed {
  id: number;
  personName: string;
  birthMonth: number;
  birthDay: number;
  birthYear: number | null;
  relationship: string;
  notes: string;
  // Optional private recipient contact & delivery address
  fullName: string | null;
  phone: string | null;
  email: string | null;
  whatsappNumber: string | null;
  deliveryAddress: string | null;
  city: string | null;
  state: string | null;
  pinCode: string | null;
  latitude: number | null;
  longitude: number | null;
  reminderCount: number;
  activeReminderCount: number;
  reminders?: ReminderDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface BirthdayCardDTO {
  id: number;
  birthdayId: number | null;
  personName?: string | null;
  title: string;
  category: CardCategory;
  templateId: string;
  recipientName: string;
  senderName: string;
  message: string;
  bgColor: string;
  accentColor: string;
  textColor: string;
  fontFamily: string;
  decorations: string[];
  photoDataUrl: string | null;
  scene?: CardScene | null;
  shareToken: string;
  shareUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledSurpriseDTO {
  id: number;
  birthdayId: number;
  personName?: string;
  cardId: number | null;
  cardTitle?: string | null;
  surpriseType: SurpriseType;
  title: string;
  message: string;
  recipientWhatsapp: string | null;
  whatsappConsent: boolean;
  deliveryAddressSnapshot: string | null;
  scheduledFor: string;
  timezone: string;
  status: 'scheduled' | 'processing' | 'sent' | 'failed' | 'skipped' | 'cancelled';
  attempts: number;
  maxAttempts: number;
  errorMessage: string;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardStats {
  totalBirthdays: number;
  todaysBirthdays: number;
  upcomingWeekBirthdays: number;
  upcomingMonthBirthdays: number;
  activeReminders: number;
  pausedReminders: number;
  activeDevices: number;
  sentNotifications: number;
  failedNotifications: number;
  savedCards: number;
  scheduledSurprises: number;
}

export interface PushSubscriptionDTO {
  id: number;
  deviceLabel: string;
  userAgent: string;
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export type DeliveryChannel =
  | 'web_push'
  | 'email'
  | 'whatsapp_share_link'
  | 'surprise_reminder';

export interface NotificationLogDTO {
  id: number;
  birthdayId: number | null;
  reminderId: number | null;
  cardId: number | null;
  surpriseId: number | null;
  recipient: string | null;
  personName: string | null;
  targetYear: number;
  channel: string;
  title: string;
  body: string;
  status: 'sent' | 'failed' | 'skipped' | 'test' | 'opened';
  attempts: number;
  errorMessage: string;
  sentAt: string;
}

export interface IntegrationStatus {
  aiAvailable: boolean;
  emailConfigured: boolean;
  emailProvider: 'smtp' | 'resend' | 'none';
  mapsConfigured: boolean;
  reverseGeocodeConfigured: boolean;
  mongoConfigured?: boolean;
}

export interface GeneratedWish {
  title: string;
  message: string;
}

export type ShopCategory = 'cakes' | 'flowers' | 'chocolates' | 'gifts';

export interface NearbyShop {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number | null;
  rating: number | null;
  userRatingCount: number | null;
  isOpenNow: boolean | null;
  openingHoursText: string[];
  phone: string | null;
  websiteURI: string | null;
  googleMapsURI: string | null;
  photoUrl: string | null;
  photoAttributions: Array<{ displayName: string; uri: string | null }>;
  category: ShopCategory;
}

export interface MongoEntryDTO {
  id: string;
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  relationship: string;
  personalNote: string;
  createdAt: string;
  updatedAt: string | null;
}
