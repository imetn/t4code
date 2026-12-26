import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

import appleAppSiteAssociation from "../web/public/.well-known/apple-app-site-association.json";
import assetLinks from "../web/public/.well-known/assetlinks.json";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({
    APP_VARIANT: process.env.APP_VARIANT,
    T4_GOOGLE_IOS_CLIENT_ID: process.env.T4_GOOGLE_IOS_CLIENT_ID,
  }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it("adds the Google callback scheme only when configured, keeping existing app links", async () => {
  vi.stubEnv("T4_GOOGLE_IOS_CLIENT_ID", "");
  const legacy = await loadConfig("development");
  expect(legacy.extra?.googleDirectory).toBeUndefined();
  vi.stubEnv("T4_GOOGLE_IOS_CLIENT_ID", "100-example.apps.googleusercontent.com");
  const configured = await loadConfig("development");
  expect(configured.scheme).toBe(legacy.scheme);
  expect(configured.plugins).toContainEqual([
    "@react-native-google-signin/google-signin",
    { iosUrlScheme: "com.googleusercontent.apps.100-example" },
  ]);
});

it.each(["prod", ""])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([
  [undefined, "com.frameflowtech.t4code"],
  ["development", "com.frameflowtech.t4code.dev"],
  ["preview", "com.frameflowtech.t4code.preview"],
  ["production", "com.frameflowtech.t4code"],
])("keeps the iOS and Android identifiers for APP_VARIANT=%j", async (value, identifier) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  expect(config.android?.package).toBe(identifier);
  // Copied thread links open this app only while app.t3.codes lists it.
  const host = new URL(DEFAULT_HOSTED_APP_URL).host;
  expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);
  expect(appleAppSiteAssociation.applinks.details[0]?.appIDs).toContain(
    `${config.ios?.appleTeamId}.${identifier}`,
  );
  expect(config.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host, pathPrefix: "/threads/" },
  ]);
  expect(assetLinks.map((link) => link.target.package_name)).toContain(identifier);
});
