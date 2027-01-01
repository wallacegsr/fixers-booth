# Security

Whoever signs in can tell your agents what to do, so treat the password like one for the
server itself. Use HTTPS if you open Fixer's Booth from another machine: see
[Open it](install.md#open-it).

- [Signing in](#signing-in)
- [What agents may do](#what-agents-may-do)
- [Previews](#previews)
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

- There is no "always allow". An approval counts once, except in a review: there it also
  covers [exactly the same command](places.md#commands-that-only-read) for the rest of that
  review. A command such as `npm test` runs what is in the project at that moment, also
  when another job has changed it since you approved.
- OpenCode's own apps do have **Allow always**. What you pick there counts for the whole
  project, also for builds you start here. For plans and reviews,
  [the plugin](install.md#add-the-plugin-to-opencode) makes sure that you are asked anyway.
  Without it, Fixer's Booth starts no plan or review in a project where OpenCode always
  allows a command, and tells you why.
- You see all of what you approve: the whole command, the lines that change in a file, or
  what a tool is given. Characters you could not see are spelled out. Nothing is masked
  here, because a mask could hide what a command does, though Hermes masks keys itself
  before it asks. If the page can't show everything, you can only deny it here.
- Under **Plan** and **Review**, OpenCode takes the editing tools away from the job and its
  helpers, also if your own settings allow everything. A command needs your approval,
  unless [it can only read](places.md#commands-that-only-read), and the job can't start or
  instruct other jobs that have fewer limits.
  The agent still reads and searches files with tools of its own.
    - Fixer's Booth approves a reading command only if your own OpenCode settings would let
      it run. It needs to know every command, option and character in the line. No model
      decides this. But it's a check of the text, not a wall around the command. For a
      project from people you don't trust, it's safer to be asked about every command,
      also under Build. Add this to `permissions` in your OpenCode settings:

      ```json
      { "action": "shell", "resource": "*", "effect": "ask" }
      ```

    - When a command shows files that it doesn't name, such as `grep -r` or `cat src/*`,
      Fixer's Booth first looks for `.env` files among them. A file with another name can
      hold secrets too, and those are shown.
    - It goes by names, so it doesn't notice a link in the project that points somewhere
      else. A `.env` that was committed can show up in `git log -p`. Git commands use the
      project's own Git settings, as Git does anywhere.
    - What your settings refuse the job stays refused. A helper that may run no commands by
      your settings can ask you here.
    - OpenCode never asks about a line with only `cd` or `export` in it, and with `>` such a
      line can still make or empty a file.
    - Tools from MCP servers and plugins follow your own OpenCode rules.
- Git commands are fixed. What you type goes along as separate text that is never run as a
  command. Addresses with a password or token in them are refused, because Git would save
  them readable in the project.
- Looking at a project starts nothing that its own Git settings name. A push only sends the
  commits, to the branch and the address, that you were shown. Committing, switching,
  pushing and getting updates do use the project's hooks and settings, as Git does
  anywhere.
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
- A [command of OpenCode](your-agents.md#files-and-commands-of-a-project) can hold shell
  lines, which look like `` !`git diff` ``. OpenCode runs those right away, without asking you,
  in every place. Fixer's Booth refuses such lines in what you type behind a command. But
  a command can also put your text into a shell line of its own, such as
  `` !`gh issue view $1` ``, and then that runs as you wrote it. So don't paste text from
  others behind a command you don't know.
    - Commands can come with a project, and replace the ones of OpenCode, such as `/review`.
      Look in its `.opencode/commands` and `.opencode/command` folders, and under `commands`
      in its `opencode.json`, before you use one in a project that somebody else wrote.
    - What an agent wrote, such as a job that Hermes proposed, never runs as a command by
      itself. It does once you change it, or send it yourself: for example after the up
      arrow or **Take back** put it in the box.

## Previews

- Whoever is signed in can open any picture that the OpenCode user can read. What is in the
  file decides whether it is one, not its name, so nothing else comes out this way.
- Showing a running app is off until you give it [an address of its own](previews.md#show-the-running-app).
  The browser keeps that address apart from Fixer's Booth, so the app can't use your sign-in,
  read the page around it or lead it elsewhere. Don't give both the same address through a
  proxy.
- That address opens nothing by itself. The page gets a link there that works once, within a
  minute, and signing out ends it.
- Only what was started in the folder of a project can be opened, not OpenCode itself or
  other services. The server of the app doesn't get your address, and of your cookies only
  those it has set itself, so no sign-in for other services on the same domain.
- Still, it is a web page that an agent wrote, running in your browser. It can send what you
  type into it anywhere, so don't enter real passwords there. It can read cookies for the
  whole domain, unless they are marked HttpOnly, as sign-ins usually are. All apps you
  preview share one address, and can read what the others keep in the browser.
- The buttons to start an app run the scripts in the project's own `package.json`, which an
  agent can change. The page shows what each one does. They run in the OpenCode container
  with the rights that OpenCode has there.
- To get to the app, Fixer's Booth starts a small program in the OpenCode container. It only
  listens to whoever has its key, which is made anew each time, and ends after ten minutes
  without use.

## What is kept, and what is sent

- The page loads nothing from other sites and sends nothing to them. There is no tracking.
- [Alerts to your phone](install.md#alerts-on-your-phone) are the one thing Fixer's Booth
  sends elsewhere, and only to the address you set. They have the agents' names, how they
  stand, and the address of your booth: no prompts, titles, commands or projects. The page
  shows only which server they go to. The rest of that address and the token are not shown
  or logged.
- Four files in the `/data` volume, which only the app can read, have the board, the models
  you picked, the IDs of your conversation with Hermes and its work that is not done yet, and
  which ended jobs you have seen. The board is not encrypted, and it holds prompts exactly as
  you wrote them, so keep passwords out of them.
- What agents write is neither saved nor logged, and a restart signs everyone out. History
  is read from Hermes when you open it.
- **Delete** under History removes a conversation from the database of Hermes, but not every
  trace of it. Hermes 1.1.2 still has the start of each request in its log, recent answers
  in its other files for a day or longer, and whatever it put in its memory. Jobs it gave to
  OpenCode, your cards, backups and what a model provider keeps are not touched either. If a
  password or key was in there, change it.
- Nothing an agent writes becomes part of the page's code. Its headings, lists, tables and
  links are drawn from a fixed set, and pictures in it only load when you
  [open them](previews.md). Links lead to web and mail addresses, nothing else. When a
  link's words differ from its address, the site is shown behind it.
- A key you give under **Add models to OpenCode** goes to OpenCode's own store, and one
  under **Change Hermes' model server** to Hermes. For a model server you add to OpenCode,
  Fixer's Booth also uses the key once to ask that server for its models. It is not kept or
  logged here, and never comes back to the page. Jobs send their prompts and files to the
  server or provider you add, so add only ones you trust.
- **Build this**, **Review this** and **Back to Build** send
  [what was said before](places.md#from-a-plan-to-a-build-to-a-review), with its files,
  to the model of the new job. If that is from another provider, it gets to see it too. The
  form has a tick box to leave it out.
- With both agents connected, the names of your projects and of the models you picked go
  along with what you ask Hermes, so the provider of its model sees them too.
- Things that look like keys or passwords are masked, but don't rely on that to catch
  everything.
- Files you send go to the agent and are not kept here. The page draws each picture again
  first, so what a camera adds, such as the place, stays behind. From Word, Excel and
  PowerPoint files only the text goes along, without notes, comments or who wrote it, but
  with hidden sheets and slides. A PDF goes as it is. OpenCode and Hermes keep files with
  the conversation.
- What is in a file can try to give the agent orders, just like a web page it reads. Be
  careful with files from people you don't know.
- A scheduled card starts without you, with the same rules and questions as one you start
  yourself. In a place where the agent may do much without asking, it may do that at night
  too.
- For the usage bars, the plugin keeps only what ChatGPT and Copilot say about limits,
  which comes in a few headers or in a message of its own. It passes over everything else
  and doesn't touch sign-ins or keys. For Claude, Claude Code in the OpenCode container is
  asked, with its own sign-in. Fixer's Booth never sees that sign-in.

## The container

It runs as an ordinary user with a read-only disk, no extra rights and no access to Docker.
