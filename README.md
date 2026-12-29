# Fixer's Booth

A small 3D cyberpunk scene that shows what your coding agents are doing and lets you steer them. It works with [OpenCode](https://opencode.ai) and [Hermes Agent](https://github.com/NousResearch/hermes-agent) running on your own server, and you use it from a browser on any machine.

![The Steep End, with one agent waiting for permission](docs/street.jpg)

Each job is a person at a desk. Their screen, the lights around their seat and the sign over their head show how it is going:

| Colour | Meaning |
|---|---|
| Cyan | Working |
| Yellow | Needs you: a permission or a question |
| Blue | Paused |
| Red | Stopped with an error |
| Green | Finished, waiting on the side until you mark it as seen |

Drones are helpers (subagents), and the tank fills with the tokens used by the jobs shown.

## The three places

Each place is for one kind of work, with a model of its own. You choose when you start an OpenCode job, and the place you are looking at is already picked. Point at a place's tab, or at a door in the scene, to see what it is for and how things stand there. Every place has a door to the other two: click it to go there.

| Place | For | Rules |
|---|---|---|
| **The Steep End**, the café out front | **Think**: plans, research and questions | Can't edit files. Commands that only look, such as `git log` or `ls`, run right away, and all others ask you first |
| **Chrome & Tonic**, the bar inside | **Build**: features and fixes | Your own OpenCode rules |
| **Neon & Nori**, the ramen and sushi place in the alley | **Quick orders**: reviews, tests, docs and small fixes | Your own OpenCode rules |

- **Places**, below the picture, sets the model and effort for each. With a fast, cheap model in Neon & Nori, your best one is left for work that needs it. Until you pick one, OpenCode uses its usual model. A change is for new jobs only.
- **Build this**, on a job at The Steep End, puts its last answer in a new job for Chrome & Tonic. You can change the text before you start it. The conversation behind the plan doesn't go along, so you don't pay for it again, but the new job may have to read some files itself.
- **Nobody waits out of sight.** The list on the side always has every job, and a yellow number on a tab means that someone there needs you. Click **waiting for you** at the top to go to them.
- Jobs that Hermes or you start elsewhere are at Chrome & Tonic, or at The Steep End if they use OpenCode's `plan` agent. Fixer's Booth can't add its rules to those.
- To see all jobs in every place, choose that under **Places**.

![Picking a model for each place](docs/places.jpg)

Hermes runs all three. Finished jobs sit apart from the active ones, and quiet ones doze in the seats that are left:

- At **The Steep End** Hermes pours tea at the counter. This is also the lookout over all three places. Each has four windows upstairs, close to its own door: 茶 on the left for the café, 酒 at the corner for the bar, and 麺 on the right for the restaurant. Click a window to go to whoever is working on that job, and to open its activity. The line above the windows and the light over each door show the most urgent status in that place, and a number such as +3 on its sign counts jobs without a window. The roof screen and the light on the street are about all jobs together, and each project is a koi. While work is under way there is traffic, and the tea bag in the big cup goes up and down. Finished jobs of its own wait at the bus stop.
- At **Chrome & Tonic** Hermes mixes drinks. Active jobs sit at the five desks and finished ones at the bar. A drink goes round on the rail for each job that is running, up to three, and the board lists who is up next. The curtain with 茶 on it leads to the café, and the shutter at the back opens on the alley.
- At **Neon & Nori** Hermes cooks the noodles. Active jobs sit at the counter and at the shrine of servers, and finished ones wait on the bench. The train and the sushi belt run while there is work under way, and a lit capsule window is a quiet job. The red gate under the train line leads to the street, and the stairs at the other end of the alley go down to the bar.

![Chrome & Tonic](docs/bar.jpg)

![Neon & Nori](docs/alley.jpg)

## The board

**Board**, next to the three places, shows prompts as cards in four lists: To do, Hermes, OpenCode and Done.

![The board](docs/board.jpg)

- **To do** is for prompts nobody has yet. Nothing is sent until you move them.
- **Drag a card to Hermes or OpenCode** to give it that prompt. OpenCode needs a project, and asks for one if the card has none. The job goes to Chrome & Tonic unless you pick another kind of work on the card, with ⋯.
- **Drag work that is under way** to the other agent and it is stopped first, after asking you. Only the prompt goes along, so the other agent starts from the beginning. Changes already made stay in the project.
- **Finished work moves to Done by itself.** Drag it back to an agent to use the prompt again. Failed and stopped work stays where it was.
- Everything you ask Hermes and every OpenCode job gets a card, also jobs that Hermes starts. **To board** next to an earlier prompt in the activity makes a new card from it.

On a touch screen, press a card for a moment before dragging. Without dragging, the ⋯ on a card does the same.

## Projects

**Projects**, next to the board, lists the folders in your workspace with their branch, changed files, and what there is to push or to get. From there you can:

- **Clone** a repository. `owner/name` means GitHub, and any `https` or `ssh` address works too. Or make a **New empty project**.
- **Check for updates** and get them. Only if that needs no merge; otherwise it changes nothing and says so.
- Switch to another branch or create one.
- See what changed, line by line, **commit** all of it, and **push**. It asks before a push, and before a commit with a file that often holds passwords or keys.
- Start a job there.

![A project with changes, ready to commit](docs/projects.jpg)

Git runs in the OpenCode container and no agent or model is involved, so it costs no tokens. It never forces a push, throws away changes or deletes anything; ask an agent for that, or for a merge. If an agent is at work in a project, it asks before changing anything there.

Only clone what you trust. OpenCode also uses settings, instructions and plugins that come with a project, and those can run commands.

Public repositories work right away. For private ones, and to commit and push, [let the container sign in](#let-git-sign-in).

## Usage

The bars at the top left show how much of your subscriptions is used: yellow from 70%, red from 90%. Click them, or the token count, for when each limit starts over and for the tokens and cost per model over the last 24 hours, 7 days or 30 days.

| Subscription | Where the numbers come from |
|---|---|
| ChatGPT, GitHub Copilot | They send them along with every reply. The plugin in OpenCode passes them on |
| Claude | Claude Code, when you use it in OpenCode as [Claude Agent](#use-your-claude-subscription) |
| OpenCode Go and budgets | OpenCode itself, when it is signed in to the OpenCode Console |

Nothing extra is asked of ChatGPT, Copilot or Claude, so their bars appear after the first reply in OpenCode and are as old as the last one. If Claude has no bar, **Usage** says why. What you use outside OpenCode counts in the percentages, but shows only after the next reply here. An API key has no subscription to measure, so look at its cost instead.

## The activity window

It works like a terminal. Enter sends and Ctrl+Enter starts a new line. The up arrow brings back earlier prompts. Typing or pasting while the output is selected goes to the prompt, and new output does not disturb text you are selecting. Steps, code and long texts fold away, one by one or with **Collapse all**. Drag the left edge of the panel to make it wider.

Open a step to see what the command printed, or the lines an edit changed. Above the activity, **Changed files** lists everything an OpenCode job changed so far, with the lines in each file. Fixer's Booth asks your agents for this when you look at it and doesn't save it. Very long output shows its start and end.

![What a job changed, and what its tests printed](docs/changes.jpg)

## History

**History**, on Hermes, lists your earlier conversations with it. Open one to read it, with the steps it took and what they printed. Reading changes nothing and costs no tokens.

**Continue** goes back to that conversation, and your next request carries on there. Below the conversation you see roughly how many tokens Hermes reads again with every request in it, so you can decide whether a new one is cheaper.

Only conversations that you started in Fixer's Booth are listed. What you do with Hermes in a terminal or a chat app stays there.

![An earlier conversation with Hermes](docs/history.jpg)

## Alerts

With **Alerts** on, your browser tells you when an agent needs you, finishes or stops with an error, while you are looking at something else. A click opens that job. An alert shows the agent's name and the job's title, never the command, and with **Hide details** on only the name.

They come from the open page and don't pass through a push service, so keep a tab open. Browsers only allow them over HTTPS or on `localhost`, and phones usually don't show them.

## What you can do

- Start a job through Hermes, or straight in OpenCode in a project you pick, as thinking, building or a quick order.
- Pick a model for each kind of work, and hand a plan to a new job that builds it.
- Pause, resume and stop one job or all of them.
- Add instructions at a job's next step, or for when it finishes.
- Start a **New conversation** with Hermes, or send `/new`. Its other slash commands only work in its own apps.
- Read earlier conversations with Hermes, and continue one.
- Approve a command once, deny it, or deny it with a reason so the job carries on another way.
- Clone, update, commit and push your projects.
- Hide all titles, text and commands with **Hide details** when someone is looking over your shoulder.
- Go on in OpenCode's or Hermes's own web page for anything else, with a link on each job. See `OPENCODE_PAGE` and `HERMES_PAGE` below.

## Tokens

Fixer's Booth never calls a model. It reads status from OpenCode and Hermes and passes on what you press. Five things to know:

- A cheaper model or a lower effort for quick orders saves the most. **Usage** shows what each model used.
- Hermes reads the whole conversation again with every request, so a long one costs more each time. Start a new one for a new subject.
- Every card you drop on an agent is a new request, and costs what that request costs.
- Extra instructions are part of the conversation, so they cost what they would cost anywhere else.
- Pausing costs nothing, but after a long pause the provider may have dropped its prompt cache. The next step then pays full price for the conversation so far.

The usage bars, History, Places and everything under Projects cost no tokens.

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
3. **Add the plugin to OpenCode.** Copy [opencode-plugin/index.js](opencode-plugin/index.js) into OpenCode's own settings folder as `~/.config/opencode/plugins/booth-hold.js`, where `~` is the home of the user OpenCode runs as. A container's console often opens as another user. OpenCode picks it up without a restart, also when you replace it with a newer one. Without it everything else works, but there is no Pause button and there are no usage bars for ChatGPT and Copilot.
4. **Open it.** `BOOTH_URL` must be exactly the address you type in the browser.

Use HTTPS if you open it from another machine; otherwise your password and your agents' output cross the network readable. A reverse proxy works, and so does `tailscale serve 8700`. It is published on `127.0.0.1` only, so set `BOOTH_BIND` if your proxy runs on another machine.

### Update

Pull the new image and start the container again. If **Usage** then says that the plugin needs an update, copy that file to OpenCode again too.

### Use your Claude subscription

OpenCode reaches a Claude plan through Claude Code, which has to be installed and signed in inside the OpenCode container. A sign-in on your own computer doesn't count there. Open the container's console as the user OpenCode runs as (for example `node`), and:

1. Run `claude --version`. If it isn't found, install it with `curl -fsSL https://claude.ai/install.sh | bash`.
2. Run `~/.local/bin/claude auth login`, open the link it shows, and paste the code back.
3. Tell OpenCode where it is: add `OPENCODE_CLAUDE_PATH: /home/node/.local/bin/claude` to the `environment` of the OpenCode service, with the home folder of that user, and update the stack.
4. In OpenCode, type `/connect` and pick **Claude Agent**. Then choose a Claude model for a place in **Places** and give it a job. The bar appears with the first reply.

Keep that user's home folder in a volume, or the sign-in is gone when the container is made again. Anyone who can open that container can use your Claude sign-in, and so can the agents that run commands in it.

### Let Git sign in

Needed for private repositories, and to commit and push. Do this once in a console of the OpenCode container, **as the user OpenCode runs as**, for example with `docker exec -it -u <user> <container> sh`:

```sh
git config --global user.name "Your name"
git config --global user.email "you@example.com"
git config --global credential.helper store
git ls-remote https://github.com/you/a-private-repository
```

The last line asks for your GitHub name and a password. Paste a [fine-grained token](https://github.com/settings/personal-access-tokens) there, not your real password. Give the token only the repositories you need, with **Contents: Read and write**. The email address ends up in every commit; GitHub has a private one for you under Settings, Emails.

Git saves this in `~/.gitconfig` and `~/.git-credentials`. Two things to know:

- **Your agents can use this sign-in too**, because they run as the same user. That is why the token should reach only a few repositories.
- If that home folder is not in a volume, the sign-in is gone when the container is made anew.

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
| `BOOTH_DATA` | `/data` in the image | The folder that keeps the board and the model of each place. Without a volume there, both are lost on a restart |
| `BOOTH_DEMO` | | `true` for made-up data and no sign-in |

Any of these can be read from a file instead, for example `BOOTH_PASSWORD_FILE=/run/secrets/booth`.

## Security

Whoever signs in can tell your agents what to do, so treat the password like one for the server itself.

- The browser never gets the OpenCode password or the Hermes key. It can only ask for the actions listed above.
- Five wrong passwords a minute from one address, or thirty from everywhere, and new sign-ins have to wait. A browser that has signed in before is counted apart, so strangers who keep guessing can't lock you out. It is recognised by a cookie that opens nothing by itself and stops working when you change the password. Behind a reverse proxy, the address comes from the `X-Forwarded-For` header the proxy adds.
- There is no "always allow". Every approval counts once.
- At The Steep End, OpenCode takes the editing tools away from the job and its helpers, also if your own settings allow everything. Commands that can write or start something else need your approval, and what your settings refuse stays refused. This guards against mistakes, not against an agent that is set on getting around it. Tools from MCP servers and plugins follow your own OpenCode rules.
- Git commands are fixed. What you type goes along as separate text that is never run as a command. Addresses with a password or token in them are refused, because Git would save them readable in the project.
- For the usage bars, the plugin keeps only what ChatGPT and Copilot say about limits, which comes in a few headers or in a message of its own. It passes over everything else and doesn't touch sign-ins or keys.
- Anything an agent writes is shown as plain text, never as part of the page. Things that look like keys or passwords are masked, but don't rely on that to catch everything.
- The page loads nothing from other sites and sends nothing to them. There is no tracking.
- Only the board and the model of each place are saved, in two files in the `/data` volume that only the app can read. The board is not encrypted, and it holds prompts exactly as you wrote them, so keep passwords out of them. What agents write is neither saved nor logged, and a restart signs everyone out. History is read from Hermes when you open it.
- The links to OpenCode and Hermes carry no password. Those pages have a sign-in of their own, so check that it is on before you make them reachable.
- The container runs as an ordinary user with a read-only disk, no extra rights and no access to Docker.

Please report security problems [privately](SECURITY.md).

## Good to know

- Pause takes effect before the next model call or tool call. A command that is already running finishes first.
- Chats you have with Hermes elsewhere are not shown, but the OpenCode jobs they start do appear.
- If Hermes soon says that a conversation has grown too long, check how much your model can read at once. Ollama often gives a model 4,096 tokens, and Hermes needs at least 64,000: set `OLLAMA_CONTEXT_LENGTH=64000` on the Ollama service.
- For Hermes there is no list of changed files.
- If Projects says that a folder belongs to another user, Hermes and OpenCode run as different users in their containers. Give the folder to the user OpenCode runs as, with `chown -R`.
- The Claude bar was checked against real replies from Claude Agent. The other usage bars were only tested with made-up replies in the format each provider uses. Providers can change that format at any time; then a bar stays away.
- Built and tested with OpenCode 2.6.7. The Hermes side is written from its documentation and source, and tested against a stand-in.

## Development

`npm run check` checks types, `npm run build` builds the page and `npm test` runs the tests. With `opencode` installed they start a private copy of it with a scripted model, so no tokens are used and your own sessions are not touched.

`server/` is the bridge and uses only what comes with Node. `web/` is the page, `opencode-plugin/` the plugin for pausing and usage.

MIT licensed. Includes [three.js](https://threejs.org), also MIT.
