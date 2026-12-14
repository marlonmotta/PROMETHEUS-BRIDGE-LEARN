import { spawnSync } from "node:child_process";

const files = process.argv.slice(2).filter((f) => f.endsWith(".rs"));
if (files.length === 0) process.exit(0);

const probe = spawnSync("rustfmt", ["--version"], { stdio: "ignore" });
if (probe.error || probe.status !== 0) {
  console.warn("[lint-staged] rustfmt nao encontrado no PATH; pulando formatacao Rust local (sera validada no CI).");
  process.exit(0);
}

const result = spawnSync("rustfmt", ["--edition", "2021", ...files], { stdio: "inherit" });
process.exit(result.status ?? 1);
