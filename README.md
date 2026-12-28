# Fixer's Booth

A small 3D cyberpunk scene that shows what your coding agents are doing and lets you steer them. It works with [OpenCode](https://opencode.ai) and [Hermes Agent](https://github.com/NousResearch/hermes-agent) running on your own server, and you use it from a browser on any machine.

![The street, with one agent waiting for permission](docs/street.jpg)

Each job is a person at a desk. Their screen, the lights around their seat and the sign over their head show how it is going:

| Colour | Meaning |
|---|---|
| Cyan | Working |
| Yellow | Needs you: a permission or a question |
| Blue | Paused |
| Red | Stopped with an error |
| Green | Finished, waiting on the side until you mark it as seen |

Drones are helpers (subagents), and the tank fills with the tokens used by the jobs shown. The list on the side always has every job, also when there are more than fit in the picture.

There are three places, and you can switch at the top at any time. They show the same jobs.

- **Street**: the overview, under the Fixer's Booth sign. Every job has a lit window in the building, up to twelve, and you can click a window to open its job. The first five active jobs sit outside with Hermes at the counter, and finished ones wait at the bus stop. The roof screen counts jobs by status, each project is a koi, and there is traffic while work is under way. Click the bar's door or the red gate to go there.
- **Café**: inside Chrome & Tonic, the bar on the corner. Hermes serves, active jobs sit at the five desks and finished ones at the bar. The board lists who is up next.
- **Alley**: Hermes runs a noodle stall in the rain. Active jobs sit at the counter and at the shrine of servers, and finished ones wait on the bench. The roof screen shows what matters most, the train runs while there is work under way, and a lit capsule window is a quiet job.

![Inside Chrome & Tonic](docs/bar.jpg)

![The alley](docs/alley.jpg)

## The board

**Board**, next to the three places, shows prompts as cards in four lists: To do, Hermes, OpenCode and Done.

![The board](docs/board.jpg)

- **To do** is for prompts nobody has yet. Nothing is sent until you move them.
- **Drag a card to Hermes or OpenCode** to give it that prompt. OpenCode needs a project, and asks for one if the card has none.
- **Drag work that is under way** to the other agent and it is stopped first, after asking you. Only the prompt goes along, so the other agent starts from the beginning. Changes already made stay in the project.
- **Finished work moves to Done by itself.** Drag it back to an agent to use the prompt again. Failed and stopped work stays where it was.
- Everything you ask Hermes and every OpenCode job gets a card, also jobs that Hermes starts. **To board** next to an earlier prompt in the activity makes a new card from it.

On a touch screen, press a card for a moment before dragging. Without dragging, the ⋯ on a card does the same.

## The activity window

It works like a terminal. Enter sends and Ctrl+Enter starts a new line. The up arrow brings back earlier prompts. Typing or pasting while the output is selected goes to the prompt, and new output does not disturb text you are selecting. Steps, code and long texts fold away, one by one or with **Collapse all**. Drag the left edge of the panel to make it wider.

Open a step to see what the command printed, or the lines an edit changed. Above the activity, **Changed files** lists everything an OpenCode job changed so far, with the lines in each file. Fixer's Booth asks your agents for this when you look at it and doesn't save it. Very long output shows its start and end.

![What a job changed, and what its tests printed](docs/changes.jpg)

## Alerts

With **Alerts** on, your browser tells you when an agent needs you, finishes or stops with an error, while you are looking at something else. A click opens that job. An alert shows the agent's name and the job's title, never the command, and with **Hide details** on only the name.

They come from the open page and don't pass through a push service, so keep a tab open. Browsers only allow them over HTTPS or on `localhost`, and phones usually don't show them.

## What you can do

- Start a job through Hermes, or straight in OpenCode in a project you pick.
- Pause, resume and stop one job or all of them.
- Add instructions at a job's next step, or for when it finishes.
- Start a **New conversation** with Hermes, or send `/new`. Its other slash commands only work in its own apps.
- Approve a command once, deny it, or deny it with a reason so the job carries on another way.
- Hide all titles, text and commands with **Hide details** when someone is looking over your shoulder.
- Go on in OpenCode's or Hermes's own web page for anything else, with a link on each job. See `OPENCODE_PAGE` and `HERMES_PAGE` below.

## Tokens

Fixer's Booth never calls a model. It reads status from OpenCode and Hermes and passes on what you press. Four things to know:

- Hermes reads the whole conversation again with every request, so a long one costs more each time. Start a new one for a new subject.
- Every card you drop on an agent is a new request, and costs what that request costs.
- Extra instructions are part of the conversation, so they cost what they would cost anywhere else.
- Pausing costs nothing, but after a long pause the provider may have dropped its prompt cache. The next step then pays full price for the conversation so far.

## Try it

Needs Node 24 or newer. The demo uses made-up data and connects to nothing.

```sh
npm ci --ignore-scripts
npm run demo
```

Then open <http://localhost:8700>.

## Install

1. **Add it to your stack.** Copy the `booth` service from [compose.example.yaml](compose.example.yaml) into the stack that runs OpenCode and Hermes, and set the variables listed there. Give each password its own long random value of letters and digits; Docker Compose drops a `$` and what follows it.
2. **Turn on the Hermes API.** Add the three `API_SERVER_` settings from the same file to your Hermes service. Keep port 8642 unpublished. If Hermes has run before, it has already made its own key, and that one wins over yours. Remove it in the Hermes container with `sed -i '/^API_SERVER_KEY=/d' /opt/data/.env`, then restart Hermes.
3. **Add the pause plugin to OpenCode.** Copy [opencode-plugin/index.js](opencode-plugin/index.js) into OpenCode's own settings folder as `~/.config/opencode/plugins/booth-hold.js`, where `~` is the home of the user OpenCode runs as. A container's console often opens as another user. OpenCode picks it up without a restart. Without it everything else works, but there is no Pause button.
4. **Open it.** `BOOTH_URL` must be exactly the address you type in the browser.

Use HTTPS if you open it from another machine; otherwise your password and your agents' output cross the network readable. A reverse proxy works, and so does `tailscale serve 8700`. It is published on `127.0.0.1` only, so set `BOOTH_BIND` if your proxy runs on another machine.

## Settings

| Variable | Default | |
|---|---|---|
| `BOOTH_PASSWORD` | | Needed. 12 characters or more |
| `BOOTH_URL` | `http://localhost:8700` | The address you open |
| `OPENCODE_URL`, `OPENCODE_PASSWORD` | | Your OpenCode server |
| `OPENCODE_USER` | `opencode` | |
| `HERMES_URL`, `HERMES_KEY` | | The Hermes API and its key |
| `OPENCODE_PAGE` | | Adds **Open in OpenCode**. The address where your browser reaches your OpenCode server, which has a web page built in |
| `HERMES_PAGE` | | Adds **Open in Hermes**. The address where your browser reaches the Hermes web app, which you start with `hermes webapp` |
| `BOOTH_WORKSPACE` | `/workspace` | The folder with your projects, as OpenCode sees it |
| `BOOTH_NAME` | `Fixer's Booth` | The name at the top and on the sign-in page |
| `BOOTH_KEEP_HOURS` | `12` | How long quiet jobs stay listed |
| `BOOTH_TOKEN_GAUGE` | `1000000` | Tokens that fill the tank |
| `BOOTH_DATA` | `/data` in the image | The folder that keeps the board. Without a volume there, the board is lost on a restart |
| `BOOTH_DEMO` | | `true` for made-up data and no sign-in |

Any of these can be read from a file instead, for example `BOOTH_PASSWORD_FILE=/run/secrets/booth`.

## Security

Whoever signs in can tell your agents what to do, so treat the password like one for the server itself.

- The browser never gets the OpenCode password or the Hermes key. It can only ask for the actions listed above.
- Five wrong passwords a minute from one address, or thirty from everywhere, and new sign-ins have to wait. A browser that has signed in before is counted apart, so strangers who keep guessing can't lock you out. It is recognised by a cookie that opens nothing by itself and stops working when you change the password. Behind a reverse proxy, the address comes from the `X-Forwarded-For` header the proxy adds.
- There is no "always allow". Every approval counts once.
- Anything an agent writes is shown as plain text, never as part of the page. Things that look like keys or passwords are masked, but don't rely on that to catch everything.
- The page loads nothing from other sites and sends nothing to them. There is no tracking.
- Only the board is saved: the prompts on your cards, in one file in the `/data` volume that only the app can read. It is not encrypted, and it holds prompts exactly as you wrote them, so keep passwords out of them. What agents write is neither saved nor logged, and a restart signs everyone out.
- The links to OpenCode and Hermes carry no password. Those pages have a sign-in of their own, so check that it is on before you make them reachable.
- The container runs as an ordinary user with a read-only disk, no extra rights and no access to Docker.

Please report security problems [privately](SECURITY.md).

## Good to know

- Pause takes effect before the next model call or tool call. A command that is already running finishes first.
- Only its own conversation with Hermes is shown. Chats you have with Hermes elsewhere stay there, but the OpenCode jobs they start do appear.
- If Hermes soon says that a conversation has grown too long, check how much your model can read at once. Ollama often gives a model 4,096 tokens, and Hermes needs at least 64,000: set `OLLAMA_CONTEXT_LENGTH=64000` on the Ollama service.
- For Hermes, output can be opened for steps since Fixer's Booth last started, and there is no list of changed files.
- Built and tested with OpenCode 2.6.7. The Hermes side is written from its documentation and source, and tested against a stand-in.

## Development

`npm run check` checks types, `npm run build` builds the page and `npm test` runs the tests. With `opencode` installed they start a private copy of it with a scripted model, so no tokens are used and your own sessions are not touched.

`server/` is the bridge and uses only what comes with Node. `web/` is the page, `opencode-plugin/` the pause plugin.

MIT licensed. Includes [three.js](https://threejs.org), also MIT.
