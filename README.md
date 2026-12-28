# Neon Drift

You are the evening courier in a painted rooftop town. Hop, spin and land level on neon-lit roofs, and the town lights up behind you. One button, one more run.

### ▶ [Play it live](https://erscheinung.github.io/Neon-Drift-2D/)

[![The menu: a courier flips past the neon title above the rooftops](assets/screenshot.png)](https://erscheinung.github.io/Neon-Drift-2D/)

| | |
| --- | --- |
| ![Riding the festival koi](assets/shots/koi.webp) | ![Grinding a string of lamps](assets/shots/wire.webp) |
| ![Bouncing between sky lanterns at dusk](assets/shots/lantern.webp) | ![The feathered trail at five times](assets/shots/trail.webp) |

## Controls

Space bar, click or tap.

| Input | What happens |
| --- | --- |
| Tap on a roof | Hop, with a spin |
| Hold in the air | Glide and steady the scooter; the lift fades after half a second |
| Let go | Dive and spin |
| Tap beside a lantern | Bounce |

## How it plays

- **Land level** for a Perfect. Perfects build the multiplier up to ×5, light windows and grow the trail.
- **Link tricks** between roofs. Lanterns, lamp wires, air hops and the koi each multiply your next landing.
- **Pick upgrades** as you ride: jump for one, ride under for the other. They last for that run and come in a fixed order.
- **It rides with you.** Speed, terrain and hazards follow how well you are doing. Roofs start to rise, fall and sink.
- **Fair hazards.** A laser or drone only appears where a jump can clear it, and a test flies every allowed layout.
- **Your sky.** A run starts at your local time of day, with tonight's moon, and rides on to sunrise.
- **Your best run** is kept on your device. This public build has no global leaderboard until you connect one.

Reduced motion is respected: no shake, flicker or camera moves.

## Tech

Plain browser JavaScript modules and [three.js](https://threejs.org/), with no build step. The art is painted and packed to WebP; shaders relight it for dusk, night and day. Rules live in small pure modules (`flow`, `spin`, `phrases`, `hazards`, `director`) with their own tests. Design notes are in [docs/midnight-paper-city.md](docs/midnight-paper-city.md).

## Development

```bash
python3 -m http.server 8177      # then open http://localhost:8177
node --test tests/*.test.mjs     # rules, routes and hazards
```

Add `?hour=18.5` to the address to preview a time of day.

## Branches

- `main` — complete static implementation for public hosting, with no leaderboard credentials.
- `airtable-integration` — optional server-side Airtable adapter. It contains no real credentials; configure secrets in the hosting provider instead.

## Security rule

Never put an Airtable personal access token, a Supabase service-role key, or another private credential in `highscore.js`, HTML, browser JavaScript, or any other file delivered to users. Browser code is public by design. If a credential has ever been committed, revoke it and create a replacement before deploying.

The browser adapter uses this API contract:

```text
GET  /api/leaderboard?limit=10&sort=score-desc
     -> { "records": [{ "name": "Pilot", "score": 123 }] }

POST /api/leaderboard
     body: { "name": "Pilot", "score": 123 }
     -> any 2xx response on success
```

## Optional Airtable leaderboard

The `airtable-integration` branch includes a serverless `api/leaderboard.js` route. To use it:

1. Create a table with `Name`, `Score`, and `Date` fields.
2. Create a restricted Airtable token with only the required record permissions and access to only this base.
3. Add these values as server-side deployment environment variables—never commit them:

   ```text
   AIRTABLE_PAT
   AIRTABLE_BASE_ID
   AIRTABLE_TABLE_ID
   ```

4. Deploy the branch and confirm that `/api/leaderboard` is same-origin with the game.
5. Add rate limiting, input validation, and abuse controls before treating scores as authoritative. The sample route validates basic input but does not prevent score spoofing.

If the project is hosted on another platform, keep the same API contract and adapt the route to that provider's serverless-function format.

## Optional Supabase leaderboard

Supabase is an alternative backend. A safe setup is:

1. Create a `scores` table with `name text`, `score integer`, and `created_at timestamptz`.
2. Enable Row Level Security and expose only the minimum read/insert policies needed by the server route.
3. Put `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in server-side environment variables. The service-role key must never be sent to the browser.
4. Implement the same `GET` and `POST` API contract above using a serverless function or Supabase Edge Function.
5. Validate name length and score range, rate-limit submissions, and consider moderation or signed scores if leaderboard integrity matters.

The public Supabase anon key is not a substitute for Row Level Security. Do not use the service-role key in `highscore.js` or ship it in frontend configuration.

## GitHub Pages

This repository is fully static, so GitHub Pages can host it directly. The workflow in `.github/workflows/pages.yml` deploys `main` automatically after each push. No npm build or deploy command is required.

## Development

Serve the folder over HTTP so ES modules load correctly; do not open `index.html` directly with `file://`:

```bash
python3 -m http.server 8177
# then open http://localhost:8177
```

## Credits

- Music: “staccato time” from the [80s song pack by Elektrobear](https://moonanagames.itch.io/80-songs-pack).
- Type: [Josefin Sans](https://fonts.google.com/specimen/Josefin+Sans), under the SIL Open Font License.
