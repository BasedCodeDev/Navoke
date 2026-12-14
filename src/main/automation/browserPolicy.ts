import { isIP } from "node:net";

// Only standard TLS ports. In particular, guest pages must never reach the
// local runtime or dev server, even via redirects or subresource requests.
export function allowedBrowserUrl(raw: string, socket = false): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/\.$/, "");
    return (url.protocol === "https:" || (socket && url.protocol === "wss:")) &&
      !url.port && !url.username && !url.password && host.includes(".") &&
      !isIP(host) && !host.startsWith("[") && !/(^|\.)(localhost|local)$/.test(host);
  } catch {
    return false;
  }
}

export function browserAddress(input: string): string | undefined {
  const raw = input.trim();
  const address = /^[a-z][\w+.-]*:/i.test(raw) ? raw : "https://" + raw;
  if (allowedBrowserUrl(address)) return new URL(address).href;
}
