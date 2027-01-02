# Troubleshooting

| What you see | What to do |
|---|---|
| No Pause button, or no bar for ChatGPT or Copilot | [Add the plugin to OpenCode](install.md#add-the-plugin-to-opencode), or replace it with the newest one if **Usage** says so |
| No bar for Claude | Open **Usage**: it says why. Usually Claude Agent is [not connected in the container](install.md#use-your-claude-subscription) |
| The Claude bar is old | Open **Usage**, which asks Claude Code again and says why if that fails. The usual reason is an old Claude Code in the OpenCode container: run `claude update` there |
| No bar for another provider | Bars appear after the first reply in OpenCode. If there is still none, the provider may have changed its format |
| Hermes refuses the key | It made its own when it first ran, and that one wins. [Remove it](install.md#turn-on-the-hermes-api) |
| Hermes soon says that a conversation has grown too long | Check how much your model can read at once. Ollama often gives a model 4,096 tokens, and Hermes needs at least 64,000: set `OLLAMA_CONTEXT_LENGTH=64000` on the Ollama service |
| **Change Hermes' model server** says that the settings service can't be reached | Check the [lines in your compose file](install.md#change-the-model-server-of-hermes). The log of Hermes says whether its dashboard started |
| **Add models to OpenCode** says that only certain providers are allowed | OpenCode's settings have `policies` that name the providers it may use. Add the line from the message there. If your compose file writes those settings at every start, change it there |
| A model is missing under **Settings** | For Hermes: pull it on the Ollama it uses, or [change its model server](places.md#choosing-a-model-for-each). For the places: [add it to OpenCode](places.md#adding-models-to-opencode) |
| OpenCode finds no models at an address | The address has to work from inside OpenCode's container, where `localhost` is the container itself. Use the name of the Ollama service, or the address of the machine it runs on |
| Hermes describes jobs, but there is no **Put on the board** | Its model didn't use the right form. Ask for "jobs for OpenCode, as job blocks", or [pick a stronger model](places.md#choosing-a-model-for-each) for Hermes |
| A job that Hermes started itself uses another model than you picked | Hermes is [asked to use yours](places.md#choosing-a-model-for-each), but decides itself. Put the job on [the board](your-agents.md#from-a-big-idea-to-jobs) and start it from there |
| No 3D picture, and no **Plan**, **Build** and **Review** at the top | The browser can't use WebGL 2. Turn on hardware acceleration in its settings, or use another one. The board, the projects and the list of agents work without it |
| The approve button stays grey | The page can't show everything that would run, and says why above the button. Deny it, or approve it in OpenCode or Hermes. If the details are hidden, press **Show details** first |
| Projects says that a folder belongs to another user | Hermes and OpenCode run as different users in their containers. Give the folder to the user OpenCode runs as, with `chown -R` |
| A repository can't be cloned or pushed | If it's private, or for a push, [let Git sign in](install.md#let-git-sign-in) |
| No alerts on your phone | Press **Settings**, then **Send a test**: it says what is wrong. Home Assistant [never says so](install.md#alerts-on-your-phone), so look in its logs |
| The board is empty after a restart | It needs [a volume on `/data`](install.md#settings) |
| A scheduled card did not start | The card says why. Fixer's Booth and the agent both have to be running [at that time](your-agents.md#start-it-later-or-again-and-again) |
| A command of your own is not in the list after `/` | OpenCode reads them from `.opencode/commands` and `opencode.json` in the project, and from `commands` in its settings folder. One with a mistake at the top is left out, and the log of OpenCode says so |
| "OpenCode has no command /…" when it was meant as text | A word with a `/` in front of it, at the very start, counts as a command. Write something in front of it |
| A plan or a review doesn't start, because OpenCode always allows a command | That would count there too. [Copy the newer plugin](install.md#add-the-plugin-to-opencode) to OpenCode, and it no longer does |
| A large file stops halfway | It may take up to 5 minutes. On a slow connection, send less at once or put it in the project folder |
| "Open in too many tabs or on too many devices" | Up to 12 pages can be open at once, on all devices together. Close one |
| A job stopped because a limit was reached | Give it [another model](places.md#another-model-for-a-job-that-is-already-there), then tell it to go on |
| No **Open a pull request** after a push | It's there for a branch on GitHub that has commits the main one doesn't have. If GitHub deleted the branch after merging, it goes away with **Check all for updates** |
| A review keeps asking for the same kind of command | It [does more than read](places.md#commands-that-only-read), or there is a `.env` in the folder it searches |
| A job stops because the model's server can't read images | OpenCode counts on pictures for a model it knows nothing about. Press **Go on without pictures**: that puts `"capabilities": { "input": ["text"] }` with the model in OpenCode's settings. If the model can see, start its server with image input instead, such as `--vision` for Basalt. To undo the setting later, take that line out, or [add the server again](places.md#adding-models-to-opencode) if you added it here |
| A Claude job stops with "No message found with message.uuid" | That is [a fault in OpenCode](https://github.com/anomalyco/opencode/issues/77217), and every new try ends the same way. Press **Go on in a new job**: it gets what you both said, but not what the old job read. It can follow a message sent while Claude is at work, so sending with **When done** is safer until OpenCode fixes it |
| An agent says it can't see a picture or read a PDF | The model it uses can't do that. Pick another one under **Settings**, or send the PDF as a Word document or text |
| A large file says "That did not go through" | A proxy in front of Fixer's Booth can limit how much is sent at once, such as nginx with `client_max_body_size`. Allow 15 MB |
| A preview stays empty, or says **Open this from Fixer's Booth** again and again | The browser holds back its sign-in, because the two addresses [don't have the same domain](previews.md#show-the-running-app). **New tab** works then |
| Fixer's Booth stops loading in one browser after a preview, with error 431 | The app set too many large cookies for the whole domain. Clear the cookies of that domain in the browser |
| A preview doesn't change by itself | The proxy in front of it has to pass on [WebSocket](previews.md#show-the-running-app) |
| A preview says that Fixer's Booth can't reach the OpenCode container | `OPENCODE_URL` has to have the name of the OpenCode service, with both on the same Docker network |

## Known limits

- Pause takes effect before the next model call or tool call. A command that is already
  running finishes first.
- Chats you have with Hermes elsewhere are not shown, but the OpenCode jobs they start do
  appear.
- For Hermes there is no list of changed files.
- Built and tested with OpenCode 2.6.7 and 2.7.0. The Hermes side is written from its documentation
  and source, and tested against a stand-in.
