/** A readable name for a browser from its user agent, such as "Chrome on Windows". */
export function deviceName(userAgent: string | null): string {
  if (!userAgent) return "A computer";
  const browser = userAgent.includes("Edg/")
    ? "Edge"
    : userAgent.includes("Chrome/")
      ? "Chrome"
      : userAgent.includes("Firefox/")
        ? "Firefox"
        : userAgent.includes("Safari/")
          ? "Safari"
          : "A browser";
  const os = userAgent.includes("Windows")
    ? "Windows"
    : userAgent.includes("Mac OS X")
      ? "Mac"
      : userAgent.includes("CrOS")
        ? "Chromebook"
        : userAgent.includes("Linux")
          ? "Linux"
          : /iPhone|iPad|Android/.test(userAgent)
            ? "a phone or tablet"
            : "a computer";
  return `${browser} on ${os}`;
}
