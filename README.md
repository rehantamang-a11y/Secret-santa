# Secret Santa

A React app for creating a Christmas gift exchange and sharing a single invite link. Each guest chooses their own name and unwraps their private draw. The organizer can track who has opened theirs.

The app uses React, Vite with Fast Refresh, and a Node API backed by SQLite. Snowfall respects reduced-motion settings, and the original music-box soundtrack starts when a guest turns it on.

## Run locally

Use Node.js 22.13 or later.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Vite and the exchange API run together on this address, with React Fast Refresh for development. **Try the demo** opens an independent sample exchange.

You can also double-click `start-secret-santa.command` on macOS.

## Production build

```sh
npm run build
npm run preview
```

The preview serves both the compiled React app and the exchange API. `npm start` builds and starts this preview in one command. Local exchanges are stored in `data/exchanges.sqlite`.

## Project structure

- `src/` holds React pages, components, styles, and API calls.
- `vite.config.js` configures Vite and React Fast Refresh.
- `dev.mjs` starts Vite middleware and the API on one HTTP server.
- `server.mjs` implements the exchange API and production preview.
- `public/assets/` contains artwork, music, local fonts, and licenses.
- `test/` covers matching, private disclosure, competing claims, persistence, and development routing.

Run `npm test` to check the exchange API.

The default address works on the computer running the app. To test from devices on your local network, run `HOST=0.0.0.0 npm run dev` and open the host computer’s local IP address before creating and sharing the invite.

## Hosting

`npm run build` produces a Cloudflare Worker at `dist/server/index.js` containing the React app and its assets. It uses the D1 binding `DB` declared in `.openai/hosting.json`. Apply the schema in `drizzle/` when deploying to a new hosted database. Sites packaging includes these migrations.

The hosted database retains exchanges and claimed names through restarts and deployments. A conditional database update reserves a guest’s name, and a unique constraint allows a browser to claim one guest per exchange. A persistent HttpOnly cookie restores the original draw when that browser returns.

Hosted and local databases are separate. The shared invite relies on guests choosing their own name. Changing browsers or clearing cookies requires a recovery mechanism to regain an existing draw.
