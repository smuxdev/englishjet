// Pronunciación en inglés. Con la voz «servidor» seleccionada, el audio lo
// sintetiza la function /api/tts (Piper en servidor, cacheado en Turso por
// texto y compartido entre usuarios) y aquí se guarda en una LRU de object
// URLs para que repetir una palabra no toque la red. Fallback: voces del navegador.

export const SERVER_VOICE_ID = "server-neural";
// Ids anteriores (Piper local retirado; voz Google descartada): se migran a la del servidor.
const LEGACY_VOICE_IDS = new Set(["piper-en_US-libritts-high", "google-neural2"]);

export function isServerVoice(name: string) {
  return name === SERVER_VOICE_ID;
}

export function migrateVoiceId(stored: string | null): string {
  if (!stored || LEGACY_VOICE_IDS.has(stored)) return SERVER_VOICE_ID;
  return stored;
}

// ---------------------------------------------------------------------------
// Reproducción y caché
// ---------------------------------------------------------------------------

let currentAudio: HTMLAudioElement | null = null;

async function playUrl(url: string): Promise<void> {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  window.speechSynthesis.cancel();
  const audio = new Audio(url);
  currentAudio = audio;
  await new Promise<void>((resolve) => {
    audio.onended = () => resolve();
    audio.onerror = () => resolve();
    audio.play().catch(() => resolve());
  });
  if (currentAudio === audio) currentAudio = null;
}

// Misma normalización que api/tts.ts (clave de la LRU local y del querystring).
function normalizeText(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

const AUDIO_CACHE_MAX = 100;
const audioCache = new Map<string, string>(); // texto normalizado → object URL
const inFlight = new Map<string, Promise<string | null>>(); // dedupe prefetch + clic simultáneos
// Tras un 502 (motor caído) o 429 (cuota) no tiene sentido insistir en cada
// clic/prefetch: se va directo a la voz nativa durante un rato.
const BACKOFF_MS = 60_000;
let serverUnavailableUntil = 0;

function cachePut(key: string, url: string) {
  audioCache.set(key, url);
  if (audioCache.size > AUDIO_CACHE_MAX) {
    const [oldest] = audioCache.keys();
    const old = audioCache.get(oldest);
    audioCache.delete(oldest);
    if (old) URL.revokeObjectURL(old);
  }
}

function cacheGet(key: string): string | undefined {
  const url = audioCache.get(key);
  if (url) {
    audioCache.delete(key); // refrescar posición LRU
    audioCache.set(key, url);
  }
  return url;
}

// Audio del servidor o null si no se pudo (sin sesión, cuota, upstream caído…).
async function fetchServerAudio(text: string): Promise<string | null> {
  const cached = cacheGet(text);
  if (cached) return cached;
  if (Date.now() < serverUnavailableUntil) return null;
  const pending = inFlight.get(text);
  if (pending) return pending;
  const promise = (async () => {
    try {
      const res = await fetch(`/api/tts?text=${encodeURIComponent(text)}`, { credentials: "same-origin" });
      // El fallback SPA de un estático responde index.html con 200: no es audio.
      if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("audio/")) {
        if (res.status >= 500 || res.status === 429) serverUnavailableUntil = Date.now() + BACKOFF_MS;
        if (res.status !== 401) console.warn(`[TTS] /api/tts ${res.status}`);
        return null;
      }
      const url = URL.createObjectURL(await res.blob());
      cachePut(text, url);
      return url;
    } catch (error) {
      console.warn("[TTS] fetch failed", error);
      return null;
    } finally {
      inFlight.delete(text);
    }
  })();
  inFlight.set(text, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

export function speakNative(text: string, voiceName?: string, voices?: SpeechSynthesisVoice[]) {
  const available = voices ?? window.speechSynthesis.getVoices();
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 0.85;
  utterance.pitch = 1;
  const voice =
    (voiceName ? available.find((v) => v.name === voiceName) : undefined) ||
    available.find((v) => v.lang === "en-US" && v.name.includes("Google")) ||
    available.find((v) => v.lang === "en-US") ||
    available.find((v) => v.lang.startsWith("en")) ||
    available[0];
  if (voice) utterance.voice = voice;
  // cancel() inmediato + speak() en el mismo tick no suena en Chrome/Brave.
  setTimeout(() => window.speechSynthesis.speak(utterance), 50);
}

// Único punto de entrada de la UI. Voz servidor → /api/tts (LRU local) con
// fallback a la mejor voz nativa; voz nativa seleccionada → tal cual.
export async function speakEnglish(text: string, selectedVoice: string, voices?: SpeechSynthesisVoice[]): Promise<void> {
  if (!isServerVoice(selectedVoice)) {
    speakNative(text, selectedVoice, voices);
    return;
  }
  const url = await fetchServerAudio(normalizeText(text));
  if (url) await playUrl(url);
  else speakNative(text, undefined, voices);
}

// Calienta la LRU con un texto que va a sonar en breve (siguiente tarjeta).
export function prefetchEnglish(text: string | undefined | null): void {
  if (!text) return;
  void fetchServerAudio(normalizeText(text));
}
