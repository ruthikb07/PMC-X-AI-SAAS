/** Absolute HTTPS service origin suitable for distribution in a mobile bundle. */
export function publicOrigin(input: string | undefined): string {
  if (!input) return "";
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      !/^\/*$/.test(url.pathname) ||
      url.search ||
      url.hash ||
      /[\\?#]/.test(input) ||
      input.trim() !== input
    )
      return "";
    if (host.startsWith("[")) {
      // Public IPv6 global unicast. Exclude documentation and transition prefixes.
      if (
        !/^\[[23][\da-f]{3}:/.test(host) ||
        /^\[(?:2001:db8:|2002:|2001:0*:)/.test(host)
      )
        return "";
    } else {
      if (
        !host.includes(".") ||
        /(^|\.)(localhost|local|internal|lan|home\.arpa|test|invalid|example|example\.(com|net|org))$/.test(
          host,
        ) ||
        host
          .split(".")
          .some((label) => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))
      )
        return "";
      if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
        const [a, b] = host.split(".").map(Number);
        if (
          a === 0 ||
          a === 10 ||
          a === 127 ||
          a >= 224 ||
          (a === 169 && b === 254) ||
          (a === 172 && b >= 16 && b <= 31) ||
          (a === 192 && b === 168) ||
          (a === 100 && b >= 64 && b <= 127) ||
          (a === 198 && (b === 18 || b === 19))
        )
          return "";
      }
    }
    return url.origin;
  } catch {
    return "";
  }
}
export function releaseOrigins(
  api: string | undefined,
  web: string | undefined,
) {
  const apiOrigin = publicOrigin(api),
    webOrigin = publicOrigin(web);
  if (!apiOrigin)
    throw Error("EXPO_PUBLIC_API_ORIGIN must be a public HTTPS API origin.");
  if (!webOrigin)
    throw Error("EXPO_PUBLIC_WEB_ORIGIN must be a public HTTPS web origin.");
  return { apiOrigin, webOrigin };
}
