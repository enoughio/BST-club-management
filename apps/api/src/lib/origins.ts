export function allowedWebOrigins() {
  const primary = process.env.WEB_ORIGIN || "http://localhost:3000";
  const origins = new Set([primary]);
  try {
    const url = new URL(primary);
    if (url.hostname === "localhost") {
      url.hostname = "127.0.0.1";
      origins.add(url.origin);
    } else if (url.hostname === "127.0.0.1") {
      url.hostname = "localhost";
      origins.add(url.origin);
    }
  } catch {
    // Keep the configured origin when WEB_ORIGIN is not a valid URL.
  }
  return [...origins];
}

export function isAllowedWebOrigin(origin: string | undefined) {
  return Boolean(origin && allowedWebOrigins().includes(origin));
}
