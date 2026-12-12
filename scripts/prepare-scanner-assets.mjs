// Copia o WASM do zxing-wasm (instalado) para public/wasm/, para o scanner
// funcionar same-origin (o padrão da lib busca o arquivo num CDN, bloqueado
// pela nossa CSP). Roda em predev/prebuild; public/wasm/ não é versionado.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "node_modules", "zxing-wasm", "dist", "reader", "zxing_reader.wasm");
const destDir = path.join(root, "public", "wasm");
const dest = path.join(destDir, "zxing_reader.wasm");

if (!fs.existsSync(src)) {
  console.warn(`[scanner:assets] wasm não encontrado em ${src} — rode npm ci`);
  process.exit(0);
}
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
console.log(`[scanner:assets] ${path.relative(root, dest)} (${fs.statSync(dest).size} bytes)`);
