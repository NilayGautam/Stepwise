import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Stepwise pages are dynamic and per-user, so no incremental cache is configured.
export default defineCloudflareConfig({});
