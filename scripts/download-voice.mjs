// Descarga el modelo Piper (empaquetado por sherpa-onnx: onnx + tokens.txt +
// espeak-ng-data) en api/_models/ si no está. Se ejecuta en `npm run build`
// (también en el build de Vercel) y en dev con `npm run download:voice`.
// Requiere `tar` con soporte bzip2 (en Linux/macOS de serie).
import { existsSync, mkdirSync, rmSync, createWriteStream } from "node:fs";
import { spawnSync } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const NAME = "vits-piper-en_US-lessac-medium";
const URL_ = `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${NAME}.tar.bz2`;
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = join(ROOT, "api/_models");
const TARGET = join(DIR, NAME);

if (existsSync(join(TARGET, "tokens.txt"))) {
  console.log(`Modelo TTS ya presente: ${TARGET}`);
  process.exit(0);
}

mkdirSync(DIR, { recursive: true });
const tarball = join(DIR, `${NAME}.tar.bz2`);
console.log(`Descargando ${URL_} …`);
const res = await fetch(URL_, { redirect: "follow" });
if (!res.ok || !res.body) {
  console.error(`Descarga fallida: ${res.status}`);
  process.exit(1);
}
await pipeline(Readable.fromWeb(res.body), createWriteStream(tarball));
const tar = spawnSync("tar", ["xjf", tarball, "-C", DIR], { stdio: "inherit" });
rmSync(tarball, { force: true });
if (tar.status !== 0 || !existsSync(join(TARGET, "tokens.txt"))) {
  console.error("No se pudo extraer el modelo (¿falta tar/bzip2?)");
  rmSync(TARGET, { recursive: true, force: true });
  process.exit(1);
}
console.log(`Modelo TTS listo en ${TARGET}`);
