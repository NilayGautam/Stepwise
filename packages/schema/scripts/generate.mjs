// Generates src/contract.ts from contract.schema.json (exported by the engine).
// With --check, fails if the committed file is out of date (CI schema drift check).
import { readFile, writeFile } from "node:fs/promises";
import { compile } from "json-schema-to-typescript";

const root = new URL("..", import.meta.url);
const schema = JSON.parse(await readFile(new URL("contract.schema.json", root), "utf8"));

// Pydantic titles every property; json-schema-to-typescript would turn each title into a named
// alias (Block1, Kind2, ...). Keep titles only on named definitions so types read cleanly.
function stripPropertyTitles(node) {
  if (Array.isArray(node)) return node.forEach(stripPropertyTitles);
  if (node === null || typeof node !== "object") return;
  if (node.properties) {
    for (const prop of Object.values(node.properties)) delete prop.title;
  }
  for (const key of ["anyOf", "oneOf", "allOf"]) {
    if (Array.isArray(node[key])) for (const sub of node[key]) if (!sub.$ref) delete sub.title;
  }
  if (node.items && !node.items.$ref) delete node.items.title;
  if (node.additionalProperties && typeof node.additionalProperties === "object") {
    delete node.additionalProperties.title;
  }
  for (const value of Object.values(node)) stripPropertyTitles(value);
}
stripPropertyTitles(schema);
const banner =
  "/* eslint-disable */\n/**\n * GENERATED FILE. Do not edit by hand.\n" +
  " * Source: services/engine/src/stepwise_engine/schema.py\n" +
  " * Regenerate: pnpm schema (after `stepwise-engine export-schema`).\n */";
const ts = await compile(schema, "ContractRoot", {
  bannerComment: banner,
  additionalProperties: false,
  strictIndexSignatures: false,
  unreachableDefinitions: true,
  style: { semi: true, singleQuote: false, printWidth: 100, trailingComma: "all" },
});
const target = new URL("src/contract.ts", root);
if (process.argv.includes("--check")) {
  const current = await readFile(target, "utf8").catch(() => "");
  if (current !== ts) {
    console.error("packages/schema/src/contract.ts is out of date. Run `pnpm schema`.");
    process.exit(1);
  }
  console.log("schema types are up to date");
} else {
  await writeFile(target, ts);
  console.log("wrote src/contract.ts");
}
