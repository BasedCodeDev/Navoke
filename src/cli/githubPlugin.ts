export interface GithubPluginPreview {
  token: string;
  url: string;
  commit: string;
  manifest: { id: string; name: string; version: string; capabilities: string[] };
  existing?: { version: string; url?: string };
}

// A single drive letter followed by slashes can be a Windows path.
export function isPluginUrl(source: string): boolean {
  return /^[a-z][a-z0-9+.-]+:\/\//i.test(source);
}

export const pluginWarning = "Plugins run with Navoke's permissions. Only install code you trust.";

export function reviewPrompt({ manifest, url, commit, existing }: GithubPluginPreview): string {
  // A repository controls its display name. Keep terminal control characters out of the review.
  const name = manifest.name.replace(/[\p{Cc}\p{Cf}]/gu, " ");
  return [
    `${name} (${manifest.id}) ${manifest.version}`,
    `Repository: ${url}`,
    `Commit: ${commit}`,
    `Declared capabilities: ${manifest.capabilities.join(", ") || "none"}`,
    ...(existing ? [`Replaces: ${existing.url ?? "local or bundled plugin"} ${existing.version}`] : []),
    pluginWarning,
    existing ? "Replace the installed plugin? [y/N] " : "Install this plugin? [y/N] "
  ].join("\n");
}
