# Secret Santa

Create a Christmas gift exchange, send out a single link, and have everyone unwrap their own private draw. The organizer can track who has opened theirs. The soundtrack is an original music-box loop. Playback starts when someone turns on **Music**, and snowfall respects the device’s reduced-motion preference.

## Run locally

Use Node.js 22.13 or later.

```sh
npm ci
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Choose **Try the demo** to go straight to the reveal flow.

## Develop

```sh
npm run dev
npm run build
npm test
```

- `src/` contains the React pages, components, and styles.
- `public/assets/` contains the artwork, music, icon, fonts, and font licenses.
- `server.mjs` serves the app and the exchange API. SQLite stores exchanges in `data/exchanges.sqlite`.
- `test/` covers matching, disclosure, competing claims, and persistence.

The default address works on the computer running the app. For testing with other devices on your private local network, run `HOST=0.0.0.0 npm start`, then open the site using the host’s local IP address before generating the link.

The shared invite relies on everyone choosing their own name. A name is reserved when its draw opens, and the same browser can reopen that draw.


## Hosting

The build produces a Cloudflare Worker at `dist/server/index.js` containing the React app and its assets. The Worker uses the D1 binding `DB`, declared in `.openai/hosting.json`. Apply the schema in `drizzle/` when deploying to a new hosted database. Sites packaging includes these migrations.

The hosted database keeps exchanges and claimed names through app restarts and deployments. A conditional database update reserves a guest’s name, and a unique constraint allows each browser to claim one guest per exchange. A persistent HttpOnly cookie recognizes a returning browser and restores its existing draw.

The local Node server continues to use `data/exchanges.sqlite`. Hosted and local databases are separate. People who change browsers or clear cookies need a recovery mechanism to regain their draw. The shared group link relies on guests choosing their own name.
