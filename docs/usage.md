# Usage and tokens

- [The usage bars](#the-usage-bars)
- [What costs tokens](#what-costs-tokens)

## The usage bars

The bars at the top left show how much of your subscriptions is used: yellow from 70%, red
from 90%. Click them, or the token count, for the day and time each limit resets, such as
"Resets Today 8:50 PM" or "Resets Wed 10:00 AM" in your own time zone, and for the tokens
and cost per model over the last 24 hours, 7 days or 30 days.

| Subscription | Where the numbers come from |
|---|---|
| ChatGPT, GitHub Copilot | They send them along with every reply. The [plugin in OpenCode](install.md#add-the-plugin-to-opencode) passes them on |
| Claude | Claude Code in the OpenCode container, once you use it as [Claude Agent](install.md#use-your-claude-subscription) |
| OpenCode Go and budgets | OpenCode itself, when it is signed in to the OpenCode Console |

How new the numbers are:

- **Claude** is asked when you open the page, then every 5 minutes while it is open, and
  when you open **Usage**, at most once a minute. The answer has everything you used, also in the Claude app or on
  another computer. Asking is not a prompt: it's what `/usage` does in Claude Code, and it
  costs no tokens. Every reply from Claude in OpenCode brings new numbers too.
- **ChatGPT and Copilot** only tell with a reply, so their bars appear after the first one
  in OpenCode and are as old as the last. What you use elsewhere counts, but shows only
  after the next reply here.
- **OpenCode's own plan** is read every 5 minutes.

**Usage** says from when each number is, and what is wrong if Claude can't be asked. An API
key has no subscription to measure, so look at its cost instead.

The Claude bar was checked against a real subscription. The other bars were only tested
with made-up replies in the format each provider uses. Providers can change that format at
any time; then a bar stays away or stops moving.

## What costs tokens

Fixer's Booth never calls a model. It reads status from OpenCode and Hermes and passes on
what you press. The usage bars, History, Settings and everything under Projects cost no
tokens. Good to know:

- A cheaper model or a lower effort saves the most. Pick one for Hermes and for each place
  under **Settings**. **Usage** shows what each model used.
- With both agents connected, every request to Hermes also says how to propose jobs for
  OpenCode, and which projects there are. That is about 250 tokens, and a hundred more once
  you pick models for the places.
- Hermes reads the whole conversation again with every request, so a long one costs more
  each time. Start a new one for a new subject.
- Every card you drop on an agent is a new request, and costs what that request costs.
  Comments on changed lines go along in one message, so they are one request together.
- A card with a schedule costs nothing while it waits. Each time it starts, it costs the
  same as when you start it by hand, also when you are not there.
- Giving a job [another model](places.md#another-model-for-a-job-that-is-already-there) means
  that the new one reads the whole conversation once at full price.
- A file you send along counts as part of the prompt, and is read again with every step like
  the rest of the conversation. For text, the page says about how many tokens it takes. For a
  picture or a PDF that depends on the model. A large file costs less in the project folder:
  name it in your request, and the agent reads only the parts it needs.
- A file you name with `@` costs nothing by itself. What the agent reads of it does.
- A command that an agent leaves running in the background, such as a server, costs nothing
  while it runs. When it ends by itself, OpenCode tells the agent, and that is a new request.
  If you [stop it here](your-agents.md#steering-it), it isn't.
- `/goal`, a command of OpenCode, lets a job go on until its goal is met, so it can use a lot.
  **Stop** ends it.
- Extra instructions are part of the conversation, so they cost what they would cost
  anywhere else.
- Pausing costs nothing, but after a long pause the provider may have dropped its prompt
  cache. The next step then pays full price for the conversation so far.
