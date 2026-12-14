const PRIVATE_HOST_PATTERN = /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/i;

function normalizeSiteUrl(rawValue: string | undefined): string | null {
  const trimmed = rawValue?.trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `${PRIVATE_HOST_PATTERN.test(trimmed) ? "http" : "https"}://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    return parsed.origin;
  } catch {
    return null;
  }
}

export function getPublicSiteUrl(): string {
  const configuredSiteUrl = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
  if (configuredSiteUrl) return configuredSiteUrl;

  const vercelUrl = normalizeSiteUrl(process.env.NEXT_PUBLIC_VERCEL_URL);
  if (vercelUrl) return vercelUrl;

  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }

  return "http://localhost:3000";
}

export function getAuthEmailRedirectUrl(): string {
  return new URL("/", getPublicSiteUrl()).toString();
}

export function isLocalhostUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLocaleLowerCase("en-US");
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0";
  } catch {
    return false;
  }
}
