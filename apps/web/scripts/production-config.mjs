// Writes wrangler.production.json: the committed wrangler.jsonc plus the production vars, read
// from this process's environment (the Deploy workflow sets them from GitHub variables).
// Vars go in a config file rather than `--var` flags because OpenNext runs wrangler through a
// shell, which would split or run a value such as "Stepwise <noreply@...>".
import { writeFileSync } from "node:fs";

import { experimental_readRawConfig as readRawConfig } from "wrangler";

const names = [
  "APP_URL",
  "ENGINE_URL",
  "AZURE_STORAGE_ACCOUNT",
  "AZURE_BLOB_ENDPOINT",
  "AZURE_QUEUE_ENDPOINT",
  "KEK_ID",
  "TURNSTILE_SITE_KEY",
  "EMAIL_MODE",
  "EMAIL_FROM",
  "FREE_LABS_PER_MONTH",
  "HOSTED_MONTHLY_BUDGET_USD",
];

const missing = names.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Missing production vars: ${missing.join(", ")}`);
  process.exit(1);
}

const { rawConfig } = readRawConfig({ config: "wrangler.jsonc" });
const vars = Object.fromEntries(names.map((name) => [name, process.env[name]]));
writeFileSync(
  "wrangler.production.json",
  `${JSON.stringify({ ...rawConfig, vars: { ...rawConfig.vars, ...vars } }, null, 2)}\n`,
);
console.log(`wrangler.production.json: ${names.length} vars`);
