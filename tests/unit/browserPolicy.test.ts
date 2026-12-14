import { expect, it } from "vitest";
import { allowedBrowserUrl, browserAddress } from "../../src/main/automation/browserPolicy";

it("normalizes bare addresses and permits secure socket subresources only", () => {
  expect(browserAddress(" example.org/path?q=1 ")).toBe("https://example.org/path?q=1");
  expect(browserAddress("https://example.org:443")).toBe("https://example.org/");
  expect(browserAddress("wss://example.org")).toBeUndefined();
  expect(allowedBrowserUrl("wss://example.org", true)).toBe(true);
});

it.each([
  "http://example.org", "https://localhost.", "https://a.localhost", "https://printer.local",
  "https://127.1", "https://2130706433", "https://[::1]", "https://[::ffff:127.0.0.1]",
  "https://example.org:39201/api", "https://user:pass@example.org", "file:///tmp/example",
  "javascript:alert(1)", "data:text/html,hello", "about:blank", ""
])("blocks guest navigation to %s", address => {
  expect(browserAddress(address)).toBeUndefined();
  expect(allowedBrowserUrl(address, true)).toBe(false);
});
