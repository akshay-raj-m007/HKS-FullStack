/** Small user-agent reader. Browsers deliberately hide some details (for example
 * the exact iPhone model), so unknown values stay null instead of being guessed. */
export interface DeviceHints {
  model?: string;
  platform?: string;
  platformVersion?: string;
}

const version = (ua: string, pattern: RegExp) =>
  pattern.exec(ua)?.[1]?.split(/[._]/)[0] ?? "";

function browserName(ua: string) {
  const rules: [string, RegExp][] = [
    ["Edge", /Edg(?:e|A|iOS)?\/([\d.]+)/],
    ["Opera", /(?:OPR|Opera)\/([\d.]+)/],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari/],
  ];
  for (const [name, pattern] of rules)
    if (pattern.test(ua)) return `${name} ${version(ua, pattern)}`.trim();
  return "Unknown";
}

function osName(ua: string, hints: DeviceHints) {
  if (/Android/.test(ua)) {
    // Reduced user agents always claim Android 10; the client hint is accurate.
    const value =
      hints.platformVersion?.split(".")[0] ||
      (/Android 10; K\)/.test(ua) ? "" : version(ua, /Android ([\d.]+)/));
    return `Android ${value}`.trim();
  }
  if (/iPhone|iPad|iPod/.test(ua))
    return `iOS ${version(ua, /OS ([\d_]+) like/)}`.trim();
  if (/Windows/.test(ua)) {
    const major = Number(hints.platformVersion?.split(".")[0]);
    if (hints.platform === "Windows" && Number.isFinite(major))
      return major >= 13 ? "Windows 11" : "Windows 10";
    return "Windows";
  }
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Unknown";
}

function brandOf(model: string) {
  const rules: [RegExp, string][] = [
    [/^(iPhone|iPad|iPod|Macintosh)/, "Apple"],
    [/^(SM-|GT-|Galaxy)/i, "Samsung"],
    [/^Pixel/i, "Google"],
    [/^(Redmi|POCO|Mi |M2\d{3}|2\d{3}[0-9A-Z]{4,})/i, "Xiaomi"],
    [/^(CPH|OPPO)/i, "OPPO"],
    [/^(RMX|realme)/i, "realme"],
    [/^(V\d{4}|vivo|I2\d{3})/i, "vivo"],
    [/^(ONEPLUS|IN20|LE2\d|NE22)/i, "OnePlus"],
    [/^(moto|XT\d)/i, "Motorola"],
    [/^(Nokia|TA-)/i, "Nokia"],
  ];
  return rules.find(([pattern]) => pattern.test(model))?.[1] ?? null;
}

export function describeDevice(ua: string, hints: DeviceHints = {}) {
  const bot = /bot|crawl|spider|preview|headless|monitor/i.test(ua);
  const tablet =
    /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua));
  const mobile = /Mobi|iPhone|iPod/.test(ua);
  const deviceType = bot
    ? "Bot"
    : tablet
      ? "Tablet"
      : mobile
        ? "Mobile"
        : "Desktop";
  let model: string | null = hints.model?.trim() || null;
  if (!model) {
    const apple = /\((iPhone|iPad|iPod)/.exec(ua)?.[1];
    const android = /Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+)/i
      .exec(ua)?.[1]
      ?.replace(/ Build\/.*$/, "")
      .trim();
    // "K" is the placeholder in reduced Android user agents, not a model.
    model =
      apple ??
      (android && !["K", "Mobile", "Tablet"].includes(android)
        ? android
        : null);
  }
  return {
    browser: browserName(ua),
    os: osName(ua, hints),
    deviceType,
    deviceModel: model,
    deviceBrand: model ? brandOf(model) : /Macintosh/.test(ua) ? "Apple" : null,
  };
}
