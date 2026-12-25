# Rare Rivals

Same question. Rarer answer. One winner.

An original head-to-head, rare-answer trivia prototype inspired by the open-ended trivia mechanics of Krillion, Kabloom and Farflung. Two people join a private room on their own devices and answer the same five prompts in secret. Unexpected correct answers score more; matching correct answers cancel each other out. A local pass-and-play option is also available.

## Play locally

Requires Node.js 20 or newer. No packages to install.

```sh
npm start
```

Open the server on port 3000. Enter your name, choose **The mixed bag** or **World wanderer**, and create a room. Send its link or six-character room code to your rival, who joins from their own browser. Both players click ready to begin. Your answers remain hidden until both are locked in or the shared 30-second server timer expires. Unsubmitted answers count as passes at the deadline. Untimed play is also available.

Each player confirms the next round and rematches independently. Refreshing the same browser tab restores its player session. Private session tokens are stored in that tab’s session storage, never in the invitation link. Rooms expire after two hours. Help does not pause online clocks. The one-device mode retains separate turns and a pausable local timer.

Local development uses an in-memory room store. Restarting the local server clears these rooms. For a shared database locally, set the Redis variables below in the process environment before running `npm start`.

## Deploy to Vercel

Use the **Other** framework preset, the build command **`npm run build`**, and the output directory **`dist`**. The included `vercel.json` configures these settings and the `/api/rooms` Node function. The build copies only browser assets into `dist`; Vercel packages the API and its server modules separately. The local Node HTTP server is not deployed.

**Online rooms require one shared Redis database.** Create an Upstash Redis database using the Vercel Marketplace (or an existing Upstash account), then configure these production environment variables on the Vercel project and redeploy:

```text
UPSTASH_REDIS_REST_URL
UPSTASH_REDIS_REST_TOKEN
```

The legacy Vercel KV names `KV_REST_API_URL` and `KV_REST_API_TOKEN` also work. `.env.example` documents the variables without containing real credentials. Do not commit credentials. In Vercel/production, missing database configuration disables online rooms with a clear error; it never silently uses isolated function memory.

The API uses Redis compare-and-set transactions to preserve simultaneous answers and enforce room capacity. Scores and deadlines are authoritative on the server. Polling responses contain only the current public state; opponent answers and validity stay private until reveal. All room state expires after two hours.

## Checks

```sh
npm test
```

Tests cover local scoring, online room flow, private snapshots, concurrent requests, stale actions, absolute deadlines, session recovery, lost-response retries, results/rematches, expiry, authorization, and Redis error handling. Browser checks use two independent browser contexts to exercise online play across separate sessions.

## Prototype scope

- Online two-player rooms plus local pass-and-play. Public own-device access requires a deployed Vercel site with the shared Redis variables above.
- 28 original prompts and 293 accepted answers. Prompts define bounded answer sets; unlisted answers and spelling variations receive no points.
- Scores are editorial difficulty ratings, **not measured population rarity**. A production rarity model would need a shared backend and sufficient real submissions.
- No copied branding, graphics, question database or music. All mascot art is original inline SVG.
- Online names, answers, and session tokens are held in the room store for up to two hours. Browser-tab session storage holds that player’s private token for reconnecting. Local player preferences stay in the browser; local matches reset on refresh.

The UI uses optional Google Fonts with system fallbacks. All gameplay runs without that external font request.
