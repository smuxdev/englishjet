import { createHash } from "node:crypto";
import { getDb } from "./_lib/db.js";
import { HttpError } from "./_lib/http.js";
import { withHandler } from "./_lib/log.js";
import { requireUser } from "./_lib/session.js";
import { TTS_MIME, TTS_VOICE_ID, synthesizeMp3 } from "./_lib/tts-engine.js";

// GET /api/tts?text=...  → audio/mpeg de la pronunciación en inglés.
//
// Síntesis bajo demanda en la propia function (Piper vía sherpa-onnx, ver
// _lib/tts-engine.ts), cacheada en Turso por texto y compartida entre
// usuarios: la primera vez que alguien pide un texto cuesta CPU (~0,1-0,5 s
// con el modelo caliente, +1-2 s si la function arranca en frío); después es
// una lectura de BD. Requiere sesión y aplica una cuota diaria de caracteres
// por usuario sobre los MISS (protege la CPU de la function, no una factura).

const MAX_CHARS = 200;
const DAILY_CHARS_PER_USER = 20_000;
const SPEED = 0.9; // algo más lento que la voz nativa del modelo: aprendices

export function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

// Voz y velocidad forman parte de la clave: cambiarlas invalida la caché sin migrar.
function cacheKey(text: string): string {
  return createHash("sha1").update(`${TTS_VOICE_ID}|${SPEED}|${text}`, "utf8").digest("hex");
}

function audioResponse(audio: Uint8Array, cache: "hit" | "miss"): Response {
  return new Response(audio, {
    status: 200,
    headers: {
      "Content-Type": TTS_MIME,
      "Content-Length": String(audio.byteLength),
      // El audio de un texto es inmutable (la clave incluye voz y velocidad):
      // el navegador no vuelve a pedirlo. private: lleva cookie de sesión.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-TTS-Cache": cache,
    },
  });
}

async function synthesize(text: string): Promise<Uint8Array> {
  try {
    return await synthesizeMp3(text, SPEED);
  } catch (error) {
    console.error(JSON.stringify({ level: "error", route: "tts", event: "tts_engine_failed", message: String(error) }));
    throw new HttpError(502, "tts_engine");
  }
}

const handler = withHandler("tts", async (req) => {
  if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
  const user = await requireUser(req);
  const raw = new URL(req.url).searchParams.get("text") ?? "";
  const text = normalizeText(raw);
  if (!text || text.length > MAX_CHARS) throw new HttpError(400, "bad_text");

  const db = getDb();
  const key = cacheKey(text);
  const hit = await db.execute({ sql: `SELECT audio FROM tts_cache WHERE key = ?`, args: [key] });
  const cached = hit.rows[0]?.audio;
  // libsql devuelve los BLOB como ArrayBuffer
  if (cached instanceof ArrayBuffer) return audioResponse(new Uint8Array(cached), "hit");

  // MISS: cuota diaria del usuario antes de gastar dinero
  const today = new Date().toISOString().slice(0, 10);
  const usage = await db.execute({
    sql: `SELECT chars FROM tts_usage WHERE user_id = ? AND date = ?`,
    args: [user.id, today],
  });
  const used = Number(usage.rows[0]?.chars ?? 0);
  if (used + text.length > DAILY_CHARS_PER_USER) throw new HttpError(429, "tts_quota");

  const audio = await synthesize(text);
  await db.batch(
    [
      {
        sql: `INSERT OR IGNORE INTO tts_cache (key, text, voice, mime, audio, chars) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [key, text, `${TTS_VOICE_ID}@${SPEED}`, TTS_MIME, audio, text.length],
      },
      {
        sql: `INSERT INTO tts_usage (user_id, date, chars) VALUES (?1, ?2, ?3)
              ON CONFLICT(user_id, date) DO UPDATE SET chars = chars + ?3`,
        args: [user.id, today, text.length],
      },
    ],
    "write"
  );
  return audioResponse(audio, "miss");
});

export const GET = handler;
