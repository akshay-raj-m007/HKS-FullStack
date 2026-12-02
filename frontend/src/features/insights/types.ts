export interface Count {
  label: string;
  count: number;
}
export interface Visitor {
  visitorId: string;
  userId: string | null;
  referrer: string | null;
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
  userAgent: string;
  browser: string;
  os: string;
  deviceType: string;
  deviceBrand: string | null;
  deviceModel: string | null;
  visits: number;
  firstSeen: string;
  lastSeen: string;
  pages: string[];
  account: {
    phone: string;
    joined: string;
    bookings: number;
    addresses: number;
  } | null;
  details: {
    languages?: string[];
    timezone?: string;
    screen?: { width: number; height: number; pixelRatio: number };
    viewport?: { width: number; height: number };
    platform?: string;
    platformVersion?: string;
    architecture?: string;
    cores?: number;
    memoryGb?: number;
    touchPoints?: number;
    colorScheme?: string;
    connection?: {
      effectiveType?: string;
      type?: string;
      downlinkMbps?: number;
      rttMs?: number;
      saveData?: boolean;
    };
  };
}
export interface Summary {
  days: number;
  retentionDays: number;
  truncated: boolean;
  mixpanel: boolean;
  totals: Record<
    | "visits"
    | "visitors"
    | "sessions"
    | "signedInUsers"
    | "todayVisitors"
    | "allVisits"
    | "allVisitors"
    | "accounts"
    | "bookings"
    | "paidBookings",
    number
  >;
  daily: { day: string; visits: number; visitors: number }[];
  breakdowns: Record<
    | "deviceType"
    | "os"
    | "browser"
    | "deviceModel"
    | "country"
    | "city"
    | "isp"
    | "network"
    | "page"
    | "referrer",
    Count[]
  >;
  visitors: Visitor[];
}
