# Installing Fixer's Booth

Fixer's Booth is one small container that runs beside your agents. You need:

- Docker with Compose, or Portainer, which runs Compose for you;
- an [OpenCode](https://opencode.ai) server,
  [Hermes Agent](https://github.com/NousResearch/hermes-agent), or both, in that stack.

The image is built by this repository's GitHub Actions and published to
`ghcr.io/wallacegsr/fixers-booth`, for amd64 and arm64.

1. [Add it to your stack](#add-it-to-your-stack)
2. [Turn on the Hermes API](#turn-on-the-hermes-api)
3. [Add the plugin to OpenCode](#add-the-plugin-to-opencode)
4. [Open it](#open-it)

Then, if you need it:

- [Updating](#updating)
- [Change the model server of Hermes](#change-the-model-server-of-hermes)
- [Use your Claude subscription](#use-your-claude-subscription)
- [Let Git sign in](#let-git-sign-in)
- [Alerts on your phone](#alerts-on-your-phone)
- [Show the running app](previews.md#show-the-running-app)
- [Settings](#settings)

## Add it to your stack

Copy the `booth` service from [compose.example.yaml](../compose.example.yaml) into the
stack that runs OpenCode and Hermes, with its `booth-data` volume, and set these:

| Variable | |
|---|---|
| `BOOTH_PASSWORD` | For signing in to Fixer's Booth. 12 characters or more |
| `BOOTH_URL` | The address you open in the browser, such as `https://booth.example.com` |
| `OPENCODE_PASSWORD` | The password of your OpenCode server |
| `HERMES_API_KEY` | The key for the Hermes API. You make it up here |

Give each password its own long random value of letters and digits: `openssl rand -hex 24`
makes one. Docker Compose drops a `$` and what follows it.

- **With Docker Compose**, put them in the `.env` file next to your compose file.
- **With Portainer**, open **Stacks**, then your stack, then **Editor**. Paste the service
  there and add the variables under **Environment variables**.

Update the stack once the next step is done too, as both change the same file.

If you use only OpenCode or only Hermes, leave out the two settings of the other.

## Turn on the Hermes API

Add the three `API_SERVER_` settings from the same file to your Hermes service. Keep port
8642 unpublished: whoever can use it can run commands as Hermes.

If Hermes has run before, it has already made its own key, and that one wins over yours.
Remove it in the Hermes container, then restart Hermes:

```sh
sed -i '/^API_SERVER_KEY=/d' /opt/data/.env
```

## Add the plugin to OpenCode

Copy [opencode-plugin/index.js](../opencode-plugin/index.js) into OpenCode's own settings
folder as `~/.config/opencode/plugins/booth-hold.js`, where `~` is the home of the user
OpenCode runs as. A container's console often opens as another user.

OpenCode picks it up without a restart, also when you replace it with a newer one. Without
it there is no Pause button, there are no usage bars for ChatGPT and Copilot, and
[**Allow always** in OpenCode](security.md#what-agents-may-do) can keep you from starting a
plan or a review. Everything else works.

## Open it

`BOOTH_URL` must be exactly the address you type in the browser.

Use HTTPS if you open it from another machine; otherwise your password and your agents'
output cross the network readable. A reverse proxy works, and so does
`tailscale serve 8700`. It is published on `127.0.0.1` only, so set `BOOTH_BIND` if your
proxy runs on another machine.

[Security](security.md) has what to think about before you do.

## Updating

Pull the new image and start the container again:

- **With Docker Compose**: `docker compose pull booth && docker compose up -d booth`
- **With Portainer**: open your stack, choose **Update the stack**, and turn on
  **Re-pull image and redeploy**.

The version you have is at the bottom of **Settings**, with a link to what changed in each.
If that says so, [copy the plugin](#add-the-plugin-to-opencode) to OpenCode again too.

`latest` is the newest version. If you would rather stay on one, use its number, such as
`0.28.0`.

## Change the model server of Hermes

To give Hermes another model server from **Settings**, with its address and key, Fixer's
Booth has to reach the settings service of Hermes. Add this to your compose file once, then
update the stack:

```yaml
  booth:
    environment:
      HERMES_SETTINGS_URL: http://hermes:9119

  hermes:
    environment:
      HERMES_DASHBOARD: "1"
      HERMES_DASHBOARD_SESSION_TOKEN: ${HERMES_API_KEY}
```

- Use the name of your own Hermes service instead of `hermes`, the same as in `HERMES_URL`.
- The token has to be the same as `HERMES_KEY`, and should have 32 characters or more.
- Keep port 9119 unpublished, like 8642: whoever can use it can change everything in Hermes.

Then open **Settings**, press **Change Hermes' model server**, and fill in the address, such
as `http://192.168.1.20:8080/v1`, and the key. Tested with Hermes 1.1.2, which calls this
service its dashboard and plans to replace it one day.

## Use your Claude subscription

OpenCode reaches a Claude plan through Claude Code, which has to be installed and signed in
inside the OpenCode container. A sign-in on your own computer doesn't count there. Open the
container's console as the user OpenCode runs as (for example `node`), and:

1. Run `claude --version`. If it isn't found, install it with
   `curl -fsSL https://claude.ai/install.sh | bash`.
2. Run `~/.local/bin/claude auth login`, open the link it shows, and paste the code back.
3. Tell OpenCode where it is: add
   `OPENCODE_CLAUDE_PATH: /home/node/.local/bin/claude` to the `environment` of the
   OpenCode service, with the home folder of that user, and update the stack.
4. In OpenCode, type `/connect` and pick **Claude Agent**. Then choose a Claude model for a
   place in **Settings** and give it a job. The bar appears by itself, or when you open
   **Usage**.

Keep that user's home folder in a volume, or the sign-in is gone when the container is made
again. Anyone who can open that container can use your Claude sign-in, and so can the
agents that run commands in it.

## Let Git sign in

Needed for private repositories, and to commit and push from [Projects](projects.md). Do
this once in a console of the OpenCode container, **as the user OpenCode runs as**, for
example with `docker exec -it -u <user> <container> sh`:

```sh
git config --global user.name "Your name"
git config --global user.email "you@example.com"
git config --global credential.helper store
cd /workspace/your-project && git push --dry-run origin HEAD
```

The last line needs a project that is already in your workspace and linked to GitHub. It
pushes nothing, but asks for your GitHub name and a password. Paste a
[fine-grained token](https://github.com/settings/personal-access-tokens) there, not your
real password. Give the token only the repositories you need, with **Contents: Read and
write**. The email address ends up in every commit; GitHub has a private one for you under
Settings, Emails.

If you only have private repositories, you can't add one before you sign in. Use
`git ls-remote https://github.com/you/a-private-repository` as the last line then. With a
public one that asks for nothing, and saves nothing.

Git saves this in `~/.gitconfig` and `~/.git-credentials`. Two things to know:

- **Your agents can use this sign-in too**, because they run as the same user. That is why
  the token should reach only a few repositories.
- If that home folder is not in a volume, the sign-in is gone when the container is made
  anew.

## Alerts on your phone

Fixer's Booth can send a short message when an agent needs you, finishes or stops with an
error, also when the page is closed. It is off until you set `BOOTH_ALERT_URL` on the
`booth` service. Then press **Settings**, and **Send a test**.

**With [ntfy](https://ntfy.sh)**, a free app for Android and iPhone:

1. Make up a topic nobody can guess: `openssl rand -hex 16` makes one. On ntfy.sh, whoever
   knows the topic can read the alerts.
2. Subscribe to that topic in the app.
3. Set `BOOTH_ALERT_URL: https://ntfy.sh/your-topic`, or the address of your own ntfy
   server. If the topic is protected, put an access token in `BOOTH_ALERT_TOKEN`.

**With Home Assistant**:

1. Make an automation with a **Webhook** trigger, and copy its address.
2. As its action, send a notification to your phone, with this as the message:
   `{{ trigger.json.message }}`
3. Set `BOOTH_ALERT_URL` to that address, such as
   `http://homeassistant.local:8123/api/webhook/your-webhook-id`. Use the IP address if the
   container doesn't know that name.

Home Assistant also answers "OK" when the webhook doesn't exist, or when it only accepts
your local network and the message came from outside. If a test says it was sent but nothing
arrives, look in the logs of Home Assistant.

Another webhook gets the same as Home Assistant: JSON with `title`, `message`, `status`
(`needs`, `error`, `done` or `test`), `url` and `agents`. Only an address with a single
short part after the server name, like the one of ntfy above, is taken for an ntfy topic.

A message has the name of your booth, the names of the agents, how they stand, and the
address you open. Treat `BOOTH_ALERT_URL` like a password.

## Settings

| Variable | Default | |
|---|---|---|
| `BOOTH_PASSWORD` | | Needed. 12 characters or more |
| `BOOTH_URL` | `http://localhost:8700` | The address you open |
| `OPENCODE_URL`, `OPENCODE_PASSWORD` | | Your OpenCode server |
| `OPENCODE_USER` | `opencode` | |
| `HERMES_URL`, `HERMES_KEY` | | The Hermes API and its key |
| `HERMES_SETTINGS_URL` | | For [changing the model server of Hermes](#change-the-model-server-of-hermes) under **Settings** |
| `OPENCODE_PAGE` | | Adds **Open in OpenCode**. The address where your browser reaches your OpenCode server, which has a web page built in |
| `HERMES_PAGE` | | Adds **Open in Hermes**. The address where your browser reaches the Hermes web app, which you start with `hermes webapp` |
| `BOOTH_WORKSPACE` | `/workspace` | The folder with your projects, as OpenCode sees it |
| `BOOTH_NAME` | `Fixer's Booth` | The name at the top and on the sign-in page |
| `BOOTH_KEEP_HOURS` | `12` | How long idle jobs stay listed. Finished and failed ones stay until you mark them as seen, and then this long |
| `BOOTH_TOKEN_GAUGE` | `1000000` | Tokens that fill the tank |
| `BOOTH_DATA` | `/data` in the image | The folder that keeps the board, with its schedules, the models you picked, which conversation with Hermes you are in, and since when finished jobs wait for you. Without a volume there, all of it is lost on a restart |
| `BOOTH_ALERT_URL` | | Sends [alerts to your phone](#alerts-on-your-phone): an ntfy topic or a webhook |
| `BOOTH_ALERT_TOKEN` | | An access token, if that address wants one |
| `BOOTH_ALERT_SECONDS` | `60` | How long nobody may have touched the page before an alert is sent. At least 30 |
| `BOOTH_PREVIEW_URL` | | The second address, for [showing a running app](previews.md#show-the-running-app) |
| `BOOTH_PREVIEW_PORT` | `8701` | The port behind that address |
| `BOOTH_CHECK_SECONDS` | `30` | How often it compares with OpenCode, in case a message got lost |
| `BOOTH_HOST`, `BOOTH_PORT` | `127.0.0.1`, or `0.0.0.0` in the image, and `8700` | Where it listens. If you change the port in Docker, change it in the compose file too |
| `BOOTH_DEMO` | | `true` for made-up data and no sign-in |

Any of these can be read from a file instead, for example
`BOOTH_PASSWORD_FILE=/run/secrets/booth`.

`BOOTH_BIND` belongs to the compose file: it is the address on your server where port 8700,
and 8701 for previews, is published, `127.0.0.1` unless you set it.
