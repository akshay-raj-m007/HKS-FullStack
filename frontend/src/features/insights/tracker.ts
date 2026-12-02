import { apiBase, currentAccessToken } from "../../api/client";

// null until the server has answered; false stops all further reporting.
let enabled: boolean | null = null;
const listeners = new Set<() => void>();
export const trackingState = () => enabled;
export function subscribeTracking(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

interface HighEntropy {
  model?: string;
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  bitness?: string;
  brands?: { brand: string; version: string }[];
  fullVersionList?: { brand: string; version: string }[];
}
type ExtendedNavigator = Navigator & {
  globalPrivacyControl?: boolean;
  deviceMemory?: number;
  connection?: {
    effectiveType?: string;
    type?: string;
    downlink?: number;
    rtt?: number;
    saveData?: boolean;
  };
  userAgentData?: {
    platform?: string;
    getHighEntropyValues(hints: string[]): Promise<HighEntropy>;
  };
};

const text = (value: string | undefined) => value?.slice(0, 100) || undefined;

function identifier(storage: () => Storage, key: string) {
  const existing = storage().getItem(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  storage().setItem(key, created);
  return created;
}

/** Only values the browser offers to any page, with no permission prompts. */
async function deviceDetails() {
  const nav = navigator as ExtendedNavigator;
  const hints = await nav.userAgentData
    ?.getHighEntropyValues([
      "model",
      "platformVersion",
      "architecture",
      "bitness",
      "fullVersionList",
    ])
    .catch(() => undefined);
  const connection = nav.connection;
  const media = (query: string) => window.matchMedia?.(query).matches;
  return {
    language: text(nav.language),
    languages: nav.languages?.slice(0, 6).map((value) => value.slice(0, 100)),
    timezone: text(Intl.DateTimeFormat().resolvedOptions().timeZone),
    screen: {
      width: window.screen.width,
      height: window.screen.height,
      pixelRatio: window.devicePixelRatio,
      colorDepth: window.screen.colorDepth,
    },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    platform: text(nav.userAgentData?.platform ?? nav.platform),
    platformVersion: text(hints?.platformVersion),
    architecture: text(hints?.architecture),
    bitness: text(hints?.bitness),
    model: text(hints?.model),
    brands: (hints?.fullVersionList ?? hints?.brands)
      ?.slice(0, 8)
      .map((item) => `${item.brand} ${item.version}`.slice(0, 100)),
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    touchPoints: nav.maxTouchPoints,
    connection: connection
      ? {
          effectiveType: text(connection.effectiveType),
          type: text(connection.type),
          downlinkMbps: connection.downlink,
          rttMs: connection.rtt,
          saveData: connection.saveData,
        }
      : undefined,
    colorScheme: media("(prefers-color-scheme: dark)")
      ? ("dark" as const)
      : ("light" as const),
    installed: media("(display-mode: standalone)"),
    cookiesEnabled: nav.cookieEnabled,
  };
}

export async function reportVisit(path: string) {
  const nav = navigator as ExtendedNavigator;
  // Opt-in at build time: without it the browser makes no extra requests.
  if (
    import.meta.env.VITE_ANALYTICS_ENABLED !== "true" ||
    enabled === false ||
    import.meta.env.VITE_DEMO_MODE === "true" ||
    nav.globalPrivacyControl ||
    nav.doNotTrack === "1"
  )
    return;
  try {
    const token = currentAccessToken();
    // Plain fetch on purpose: analytics must never refresh or end a session.
    const response = await fetch(apiBase + "/insights/visit", {
      method: "POST",
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({
        visitorId: identifier(() => window.localStorage, "loop-visitor"),
        sessionId: identifier(() => window.sessionStorage, "loop-session"),
        path: path.slice(0, 200),
        referrer:
          document.referrer && !document.referrer.startsWith(location.origin)
            ? document.referrer.slice(0, 300)
            : undefined,
        details: await deviceDetails(),
      }),
    });
    const result = await response.json();
    if (typeof result?.data?.enabled === "boolean") {
      enabled = result.data.enabled;
      listeners.forEach((listener) => listener());
    }
  } catch {
    /* Analytics is optional; the application carries on. */
  }
}
