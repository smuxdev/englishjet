import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";

// Motor TTS en servidor: Piper (VITS) vía sherpa-onnx (addon nativo, CPU) +
// codificación MP3 con LAME en WASM. Coste 0 €: sin API externa ni clave.
//
// Modelo: api/_models/vits-piper-en_US-lessac-medium (63 MB onnx + espeak-ng-data
// 19 MB), descargado por scripts/download-voice.mjs (gitignored; en Vercel se
// baja durante el build e `includeFiles` lo empaqueta con la function).
//
// Singleton por instancia de function: cargar el modelo cuesta ~0,6 s (más en
// Vercel) y se reutiliza entre invocaciones calientes. Síntesis medida en
// local (1 hilo): ~65 ms una palabra, ~320 ms una frase de 3,5 s.

export const TTS_VOICE_ID = "piper-en_US-lessac-medium";
export const TTS_MIME = "audio/mpeg";
const MP3_KBPS = 32; // mono, voz: ~4 KB/s, indistinguible de más bitrate para habla

const require = createRequire(import.meta.url);

interface GeneratedAudio {
  samples: Float32Array;
  sampleRate: number;
}
interface OfflineTts {
  sampleRate: number;
  generate(req: { text: string; sid: number; speed: number }): GeneratedAudio;
}
interface Mp3Encoder {
  configure(p: { sampleRate: number; channels: 1 | 2; bitrate?: number }): void;
  encode(samples: readonly Float32Array[]): Uint8Array;
  finalize(): Uint8Array;
}

function modelDir(): string {
  const configured = process.env.TTS_MODEL_DIR;
  const candidates = [
    configured,
    path.resolve(process.cwd(), "api/_models/vits-piper-en_US-lessac-medium"),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), "../_models/vits-piper-en_US-lessac-medium"),
  ].filter((c): c is string => Boolean(c));
  const found = candidates.find((c) => existsSync(path.join(c, "tokens.txt")));
  if (!found) throw new Error(`Modelo TTS no encontrado. Probado: ${candidates.join(", ")}. Ejecuta: node scripts/download-voice.mjs`);
  return found;
}

let ttsPromise: Promise<OfflineTts> | null = null;
let encoderPromise: Promise<Mp3Encoder> | null = null;

function getTts(): Promise<OfflineTts> {
  if (!ttsPromise) {
    ttsPromise = (async () => {
      const dir = modelDir();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const sherpa = require("sherpa-onnx-node") as {
        OfflineTts: { createAsync(config: unknown): Promise<OfflineTts> };
      };
      const start = Date.now();
      const tts = await sherpa.OfflineTts.createAsync({
        model: {
          vits: {
            model: path.join(dir, "en_US-lessac-medium.onnx"),
            tokens: path.join(dir, "tokens.txt"),
            dataDir: path.join(dir, "espeak-ng-data"),
          },
          numThreads: 1,
          debug: false,
          provider: "cpu",
        },
        maxNumSentences: 1,
      });
      console.log(JSON.stringify({ ts: new Date().toISOString(), level: "info", event: "tts_model_loaded", ms: Date.now() - start }));
      return tts;
    })().catch((error: unknown) => {
      ttsPromise = null; // permitir reintento en la próxima invocación
      throw error;
    });
  }
  return ttsPromise;
}

function getEncoder(): Promise<Mp3Encoder> {
  if (!encoderPromise) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createMp3Encoder } = require("wasm-media-encoders") as { createMp3Encoder(): Promise<Mp3Encoder> };
    encoderPromise = createMp3Encoder().catch((error: unknown) => {
      encoderPromise = null;
      throw error;
    });
  }
  return encoderPromise;
}

// Texto → MP3 mono. Las invocaciones se serializan implícitamente: la síntesis
// es síncrona en el hilo de Node (una function atiende una petición a la vez).
export async function synthesizeMp3(text: string, speed = 1.0): Promise<Uint8Array> {
  const [tts, encoder] = await Promise.all([getTts(), getEncoder()]);
  const audio = tts.generate({ text, sid: 0, speed });
  if (!audio.samples.length) throw new Error("TTS devolvió audio vacío");
  encoder.configure({ sampleRate: audio.sampleRate, channels: 1, bitrate: MP3_KBPS });
  // encode()/finalize() devuelven VISTAS sobre el buffer interno del WASM: hay
  // que copiar cada una antes de la siguiente llamada o se pisa el contenido.
  const head = encoder.encode([audio.samples]).slice();
  const tail = encoder.finalize().slice();
  const mp3 = new Uint8Array(head.length + tail.length);
  mp3.set(head);
  mp3.set(tail, head.length);
  return mp3;
}
