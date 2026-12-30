# Development

You need Node 24 or newer.

```sh
npm ci --ignore-scripts
npm run demo      # builds the page and opens the demo on http://localhost:8700
npm run check     # checks types
npm run format    # lays out the code; the checks fail if you skip this
npm run build     # builds the page
npm test          # runs the tests
```

The demo uses made-up data and connects to nothing.

With `opencode` installed, the tests start a private copy of it with a scripted model, so
no tokens are used and your own sessions are not touched. Without it, those tests are
skipped.

## How it's put together

| Folder | |
|---|---|
| `server/` | The bridge between the page and your agents. Uses only what comes with Node |
| `web/` | The page, with the three scenes. Uses [three.js](https://threejs.org) |
| `opencode-plugin/` | The plugin for pausing and usage |
| `test/` | The tests, with stand-ins for Hermes and for a model |

GitHub Actions runs the checks and tests on every push, then builds the image, with the
server as one plain JavaScript file. Only `main` and version tags are published.
