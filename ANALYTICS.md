# Owner analytics

Page-view analytics with an owner-only dashboard at `/insights`, and optional server-side forwarding to Mixpanel. **Off by default.**

## Settings (backend environment only)

| Name                       | Purpose                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ANALYTICS_ENABLED`        | `true` records visits.                                                                                                                                       |
| `ADMIN_DASHBOARD_CODE`     | Dashboard code, at least 12 characters. Shorter or empty keeps the dashboard closed.                                                                         |
| `ANALYTICS_RETENTION_DAYS` | Older records are deleted. Default 90.                                                                                                                       |
| `IP_LOOKUP_PROVIDER`       | `none` (default) or `ipwhois`. The latter sends visitor IPs to https://ipwho.is for ISP and city. Its free tier allows 1,000 lookups a day; check its terms. |
| `MIXPANEL_TOKEN`           | Project token. Empty disables forwarding.                                                                                                                    |
| `MIXPANEL_API_HOST`        | Match your project's data residency: `api`, `api-eu` or `api-in` `.mixpanel.com`.                                                                            |

Never use `VITE_*` variables for these.

The browser reports visits only when the **frontend** is also built with `VITE_ANALYTICS_ENABLED=true` (a plain on/off switch, not a secret).

## Local use

Stop the dev server, then:

```sh
npm run generate -w backend
npm run migrate
```

Add to `backend/.env`:

```dotenv
ANALYTICS_ENABLED=true
ADMIN_DASHBOARD_CODE=<your own long random code>
MIXPANEL_TOKEN=<optional>
```

Add `VITE_ANALYTICS_ENABLED=true` to `frontend/.env`.

On SQLite each recorded visit is another write that other requests may briefly wait behind. Leave recording off locally when you are not working on it.

Run `npm run dev`, browse the app, then click the faint dot at the bottom of any page (or open `/insights`). Local visits come from a private address, so they have no location or provider.

## Hosted use

Deploying applies the `visitor_analytics` migration, which only adds the `VisitorEvent` table. Then set the backend variables in Render and restart, and add `VITE_ANALYTICS_ENABLED=true` to the Vercel project's environment variables and redeploy the frontend. After enabling, check that your own visit shows your real public IP: forwarding through the Vercel rewrite and Render proxies has not been verified.

To turn it off, set `ANALYTICS_ENABLED=false`.

## What can and cannot be collected

Collected: IP address, location and provider (when available), browser, operating system, device type, model where the browser shares it, screen, window, CPU threads, approximate memory, languages, time zone, connection estimates, pages, external referrer, and the account when signed in.

Browsers do not expose: Wi-Fi name, mobile carrier name, phone number of a device, IMEI, MAC address, or precise GPS without a permission prompt (not requested). iPhones report only "iPhone". Phone models and connection estimates come mainly from Chromium browsers such as Chrome on Android. Network quality such as `4g` is a speed class, not proof of mobile data.

## Privacy and security

- While recording is on, every page shows a one-line disclosure. Browsers sending Global Privacy Control or Do Not Track are not recorded.
- IP addresses and device details are personal data. Before collecting from real visitors, publish a privacy notice and check the rules that apply to you (for example India's DPDP Act, or GDPR).
- Account phone numbers appear in the dashboard but are never sent to Mixpanel. Record identifiers and query strings are removed from stored paths.
- The code is verified on the server and exchanged for a 30-minute token held in page memory. Attempts are rate limited per process. The hidden link is a convenience, not the protection.
- Addresses read from proxy headers can be forged by calling the API directly. Treat analytics as informative, not as evidence.
