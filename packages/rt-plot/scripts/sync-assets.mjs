import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(pkgRoot, "..", "..");

const tokensPath = path.join(repoRoot, "cartography", "tokens.json");
const iconsPath = path.join(repoRoot, "cartography", "icons.json");
const outDir = path.join(pkgRoot, "src", "generated");

fs.mkdirSync(outDir, { recursive: true });

const tokensJson = JSON.parse(fs.readFileSync(tokensPath, "utf-8"));
const iconsJson = JSON.parse(fs.readFileSync(iconsPath, "utf-8"));

fs.writeFileSync(
  path.join(outDir, "tokens.ts"),
  `// Auto-generated from cartography/tokens.json by scripts/sync-assets.mjs\n\nexport const DEFAULT_TOKENS_RAW = ${JSON.stringify(tokensJson, null, 2)} as const;\n`,
  "utf-8",
);

fs.writeFileSync(
  path.join(outDir, "icons.ts"),
  `// Auto-generated from cartography/icons.json by scripts/sync-assets.mjs\n\nexport const DEFAULT_ICONS: Record<string, string> = ${JSON.stringify(iconsJson, null, 2)};\n`,
  "utf-8",
);

console.log("Synced cartography/tokens.json and cartography/icons.json -> src/generated/");
