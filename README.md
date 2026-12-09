# English Jet

Operations, verified infrastructure identifiers, database procedures, and the reusable new-project playbook: [docs/OPERATIONS.md](docs/OPERATIONS.md).

Aplicación para aprender vocabulario inglés → español con repetición espaciada (Leitner, cajas 1-5 con intervalos 1/3/7/14/21 días), sesiones de estudio tipo flashcard (recall activo, atajos de teclado), pronunciación con voz neuronal generada en el servidor (Piper, cacheada para todos los usuarios) e IPA AmE.

## Requisitos
- **Node.js 24** (`node -v`), matching the linked Vercel runtime
- **npm 10+** (`npm -v`)

## Instalación en otro ordenador (desde GitHub)
```bash
# 1. Clonar
git clone https://github.com/smuxdev/englishjet.git
cd englishjet

# 2. Instalar dependencias
npm ci

# 3. Desarrollo (con hot-reload)
npm run dev
# abre http://localhost:5173
# Bajo `npm run dev` cada tarjeta tiene botón de editar (lápiz): los cambios
# de término/traducción/ejemplo se escriben en public/duo_cards_en_export.csv.
# En el build estático la edición se oculta (no hay servidor que escriba).

# 4. Build de producción
npm run build
# genera dist/

# 5. Previsualizar el build
npm run preview
# o servir dist con cualquier servidor estático:
# npx serve dist
# python3 -m http.server --directory dist 8000
```

## Distribuible ZIP (sin necesidad de clonar)
Si te llevas el ZIP ya compilado:

1. En el PC origen: `npm run build` y luego `zip -r englishjet-dist.zip dist` (o `tar czf englishjet-dist.tar.gz dist`)
2. En el PC destino, descomprime y sirve:
```bash
unzip englishjet-dist.zip
npx serve dist
# o
python3 -m http.server --directory dist 8000
```
Abre `http://localhost:3000` (serve) o `http://localhost:8000` (python).

## Despliegue en Vercel
Importa el repo en [vercel.com/new](https://vercel.com/new) (framework Vite, autodetectado: `npm run build` → `dist/`). Las serverless functions de `api/` se despliegan automáticamente.

- **Pronunciación**: `api/tts` sintetiza en la propia function con Piper (`sherpa-onnx-node`, sin servicios externos ni coste) una vez por texto y lo cachea en Turso para todos los usuarios. El modelo (~80 MB, gitignored) se descarga en el build con `scripts/download-voice.mjs` y se empaqueta con la function (`includeFiles` en `vercel.json`).
- **Backend setup**: the existing production database is `englishjet` in Turso organization `babytruckdriver`; do not recreate it. For a new environment, create a separate database, apply `db/schema.sql` with `scripts/migrate.mjs`, and set server-only `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` and `REGISTRATION_CODE` in Vercel. Missing database configuration in a deployed backend is an error. Static-only hosting supports CSV + localStorage but has no accounts or remote persistence.
- Sin cuenta, la edición de palabras sigue siendo solo-dev (no hay servidor que escriba el CSV): tras editar en local, commit del CSV y push para publicar.

## Backend y cuentas
- `api/` — Vercel Functions (firma web `Request → Response`): `auth/[action]` (register/login/logout/me; sesiones opacas en cookie httpOnly, scrypt, rate-limit de login), `cards` + `cards/[id]` + `cards/import` (CRUD del mazo por usuario), `activity` (log de estudio), `tts` (pronunciación: Piper en servidor cacheado en Turso, cuota diaria por usuario) y `suggest-examples` (proxy Tatoeba autenticado).
- **Authentication and storage**: with the backend present, anonymous visitors see the welcome/login screen; authenticated users get a private database-backed deck. Development offers a local CSV bypass; static-only hosting uses CSV/localStorage. `src/services/deckStore.ts` separates local and remote stores.
- **Desarrollo local**: `cp .env.example .env.local && npm run db:migrate` crea una SQLite en `.data/dev.db`; `npm run download:voice` baja el modelo de voz; `npm run dev` monta los mismos handlers de `api/` como middleware (no requiere `vercel dev`).
- **Schema changes**: `db:migrate` currently executes only the idempotent bootstrap schema. It does not discover numbered migrations or alter existing tables. See the operations guide before evolving a deployed schema.

## Notas
- **CSV** `public/duo_cards_en_export.csv` (638 palabras con `pronunciation` IPA) se copia a `dist/` en el build.
- **Frases extra** `public/extra_examples.csv` (~1.900 frases reales, 2-4 por palabra): la sesión de estudio rota entre ellas en cada repaso para que la palabra no quede ligada a una única frase. Regenerable con `npm run fetch:examples` (requiere `curl` y `bunzip2`). Frases del corpus [Tatoeba](https://tatoeba.org), licencia [CC-BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/).
- **localStorage**: solo se persisten progreso y preferencias (`vocabulary_progress` — mapa término→{caja Leitner, próxima revisión} —, `vocabulary_voice`, `vocabulary_filter`, `vocabulary_direction`, `vocabulary_session_size`, `vocabulary_study_mode`, `vocabulary_autoplay`, `vocabulary_activity` — historial de estudio para racha/estadísticas). La lista de palabras se lee siempre del CSV; los formatos antiguos (`vocabulary_learned`, `vocabulary_words`) se migran automáticamente sin perder progreso.
