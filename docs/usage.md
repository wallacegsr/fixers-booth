# Usage and tokens

- [The usage bars](#the-usage-bars)
- [What costs tokens](#what-costs-tokens)

## The usage bars

The bars at the top left show how much of your subscriptions is used: yellow from 70%, red
from 90%. Click them, or the token count, for when each limit starts over and for the
tokens and cost per model over the last 24 hours, 7 days or 30 days.

| Subscription | Where the numbers come from |
|---|---|
| ChatGPT, GitHub Copilot | They send them along with every reply. The [plugin in OpenCode](install.md#add-the-plugin-to-opencode) passes them on |
| Claude | Claude Code, when you use it in OpenCode as [Claude Agent](install.md#use-your-claude-subscription) |
| OpenCode Go and budgets | OpenCode itself, when it is signed in to the OpenCode Console |

Nothing extra is asked of ChatGPT, Copilot or Claude, so their bars appear after the first
reply in OpenCode and are as old as the last one. If Claude has no bar, **Usage** says why.
What you use outside OpenCode counts in the percentages, but shows only after the next
reply here. An API key has no subscription to measure, so look at its cost instead.

The Claude bar was checked against real replies from Claude Agent. The other usage bars
were only tested with made-up replies in the format each provider uses. Providers can
change that format at any time; then a bar stays away.

## What costs tokens

Fixer's Booth never calls a model. It reads status from OpenCode and Hermes and passes on
what you press. The usage bars, History, Places and everything under Projects cost no
tokens. Five things to know:

- A cheaper model or a lower effort for quick orders saves the most. **Usage** shows what
  each model used.
- Hermes reads the whole conversation again with every request, so a long one costs more
  each time. Start a new one for a new subject.
- Every card you drop on an agent is a new request, and costs what that request costs.
- Extra instructions are part of the conversation, so they cost what they would cost
  anywhere else.
- Pausing costs nothing, but after a long pause the provider may have dropped its prompt
  cache. The next step then pays full price for the conversation so far.
