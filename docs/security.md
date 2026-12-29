# Security

Whoever signs in can tell your agents what to do, so treat the password like one for the
server itself. Use HTTPS if you open Fixer's Booth from another machine: see
[Open it](install.md#open-it).

- [Signing in](#signing-in)
- [What agents may do](#what-agents-may-do)
- [What is kept, and what is sent](#what-is-kept-and-what-is-sent)
- [The container](#the-container)

Please report security problems [privately](../SECURITY.md).

## Signing in

- The browser never gets the OpenCode password or the Hermes key. It can only ask for a
  fixed list of actions.
- Five wrong passwords a minute from one address, or thirty from everywhere, and new
  sign-ins have to wait. A browser that has signed in before is counted apart, so strangers
  who keep guessing can't lock you out. It is recognised by a cookie that opens nothing by
  itself and stops working when you change the password. Behind a reverse proxy, the address
  comes from the `X-Forwarded-For` header the proxy adds.
- The sign-in cookie opens nothing by itself. Browsers send cookies to every port of a
  host, so a web server that an agent starts on the same machine could get to see it. The
  page also sends a key that browsers keep apart for each port.
- The links to OpenCode and Hermes carry no password. Those pages have a sign-in of their
  own, so check that it is on before you make them reachable.

## What agents may do

- There is no "always allow". Every approval counts once.
- You see all of what you approve: the whole command, or the lines that change in a file.
  Characters you could not see are spelled out, and what follows words like `token=` is
  not masked here, because that could hide a command. What is too long to show can only be
  denied.
- At The Steep End, OpenCode takes the editing tools away from the job and its helpers,
  also if your own settings allow everything. A short list of commands that only look is
  free. Everything else needs your approval, also `find`, `rg` and most forms of `git log`
  and `git diff`, because the right option makes those write files or start programs. What
  your settings refuse stays refused. Tools from MCP servers and plugins follow your own
  OpenCode rules.
- Git commands are fixed. What you type goes along as separate text that is never run as a
  command. Addresses with a password or token in them are refused, because Git would save
  them readable in the project.
- Looking at a project starts nothing that its own Git settings name, and a push only goes
  to the address you were shown. Committing, switching and getting updates do use the
  project's hooks and filters, as Git does anywhere.
- An agent that may edit files but has to ask before it runs a command can put a command
  in the `.git` folder, where Git runs it later. To prevent that, add this at the end of
  `permissions` in your OpenCode settings:

  ```json
  { "action": "edit", "resource": "*.git/*", "effect": "deny" }
  ```

- Whoever can run commands in the OpenCode container can also read `OPENCODE_PASSWORD`
  there, and answer their own questions with it. Rules that ask help with an agent that
  means well. To contain one that doesn't, limit what the container itself can reach.
- A Git or Claude sign-in in the OpenCode container can be used by the agents that run
  there. Give a token [only the repositories you need](install.md#let-git-sign-in).

## What is kept, and what is sent

- The page loads nothing from other sites and sends nothing to them. There is no tracking.
- Only the board and the model of each place are saved, in two files in the `/data` volume
  that only the app can read. The board is not encrypted, and it holds prompts exactly as
  you wrote them, so keep passwords out of them.
- What agents write is neither saved nor logged, and a restart signs everyone out. History
  is read from Hermes when you open it.
- Anything an agent writes is shown as plain text, never as part of the page. Things that
  look like keys or passwords are masked, but don't rely on that to catch everything.
- For the usage bars, the plugin keeps only what ChatGPT and Copilot say about limits,
  which comes in a few headers or in a message of its own. It passes over everything else
  and doesn't touch sign-ins or keys.

## The container

It runs as an ordinary user with a read-only disk, no extra rights and no access to Docker.
