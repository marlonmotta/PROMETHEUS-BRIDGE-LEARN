import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const PERSONAS_DIR = path.join(ROOT, "personas");
const MANIFEST_PATH = path.join(PERSONAS_DIR, "manifest.json");
const CATALOG_DIRS = ["fictional", "real"];
const MAX_PERSONA_BYTES = 100_000;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

const errors = [];

function validatePersonaFile(absPath, relLabel, seenIds) {
  let raw;
  try {
    const stat = fs.statSync(absPath);
    if (stat.size > MAX_PERSONA_BYTES) {
      errors.push(`${relLabel}: excede limite de 100KB (${stat.size} bytes)`);
      return;
    }
    raw = fs.readFileSync(absPath, "utf8");
  } catch (err) {
    errors.push(`${relLabel}: falha ao ler arquivo (${err.message})`);
    return;
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    errors.push(`${relLabel}: JSON invalido (${err.message})`);
    return;
  }

  const id = data?.meta?.id;
  if (typeof id !== "string" || !SAFE_ID_RE.test(id)) {
    errors.push(`${relLabel}: campo obrigatorio 'meta.id' ausente ou invalido`);
  } else if (seenIds) {
    if (seenIds.has(id)) {
      errors.push(`${relLabel}: meta.id duplicado '${id}' (ja definido em ${seenIds.get(id)})`);
    } else {
      seenIds.set(id, relLabel);
    }
  }

  const displayName = data?.meta?.display_name || data?.meta?.name;
  if (typeof displayName !== "string" || displayName.trim().length === 0) {
    errors.push(`${relLabel}: campo obrigatorio 'meta.display_name' ou 'meta.name' ausente`);
  }

  const systemPrompt = data?.prompts?.system_prompt;
  if (typeof systemPrompt !== "string" || systemPrompt.trim().length === 0) {
    errors.push(`${relLabel}: campo obrigatorio 'prompts.system_prompt' ausente`);
  }
}

const cliFiles = process.argv.slice(2).filter(Boolean);

if (cliFiles.length > 0) {
  let includesManifest = false;
  for (const arg of cliFiles) {
    const abs = path.resolve(ROOT, arg);
    const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
    if (rel === "personas/manifest.json") {
      includesManifest = true;
      continue;
    }
    if (rel.startsWith("personas/templates/")) continue;
    if (rel.startsWith("personas/") && rel.endsWith(".json")) {
      validatePersonaFile(abs, rel, null);
    }
  }
  if (includesManifest) {
    validateFullCatalog();
  }
} else {
  validateFullCatalog();
}

function validateFullCatalog() {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  } catch (err) {
    errors.push(`personas/manifest.json: falha ao ler/parsear (${err.message})`);
    return;
  }

  if (!Array.isArray(manifest?.personas)) {
    errors.push("personas/manifest.json: campo 'personas' deve ser um array");
    return;
  }

  const manifestSet = new Set();
  for (const entry of manifest.personas) {
    if (typeof entry !== "string" || !entry.endsWith(".json") || entry.includes("..")) {
      errors.push(`personas/manifest.json: entrada invalida '${entry}'`);
      continue;
    }
    if (manifestSet.has(entry)) {
      errors.push(`personas/manifest.json: entrada duplicada '${entry}'`);
      continue;
    }
    manifestSet.add(entry);

    const abs = path.join(PERSONAS_DIR, entry);
    if (!fs.existsSync(abs)) {
      errors.push(`personas/manifest.json: arquivo listado nao existe '${entry}'`);
    }
  }

  const seenIds = new Map();
  for (const dirName of CATALOG_DIRS) {
    const dirPath = path.join(PERSONAS_DIR, dirName);
    if (!fs.existsSync(dirPath)) continue;
    for (const file of fs.readdirSync(dirPath)) {
      if (!file.endsWith(".json")) continue;
      const manifestKey = `${dirName}/${file}`;
      if (!manifestSet.has(manifestKey)) {
        errors.push(`personas/${manifestKey}: arquivo nao registrado em personas/manifest.json`);
      }
      validatePersonaFile(path.join(dirPath, file), `personas/${manifestKey}`, seenIds);
    }
  }

  if (errors.length === 0) {
    console.log(`[validate-personas] OK: ${seenIds.size} personas validadas e sincronizadas com manifest.json.`);
  }
}

if (errors.length > 0) {
  console.error(`[validate-personas] ${errors.length} erro(s) encontrado(s):`);
  for (const msg of errors) {
    console.error(`  - ${msg}`);
  }
  process.exit(1);
}
