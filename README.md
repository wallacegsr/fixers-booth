<div align="center">

<img src="web/icon.svg" width="112" height="112" alt="">

<h1><img src="web/logo.svg" width="560" alt="Fixer's Booth"></h1>

<p>
<strong>A 3D cyberpunk scene for the coding agents on your own server.</strong><br>
See what OpenCode and Hermes are working on, approve or steer a job,<br>
and pause or stop it, from a browser on any machine.
</p>

<p>
<a href="https://github.com/wallacegsr/fixers-booth/pkgs/container/fixers-booth"><img src="https://img.shields.io/github/package-json/v/wallacegsr/fixers-booth?label=version" alt="Latest version"></a>
<a href="https://github.com/wallacegsr/fixers-booth/actions/workflows/image.yml"><img src="https://img.shields.io/github/actions/workflow/status/wallacegsr/fixers-booth/image.yml?branch=main&logo=github&label=image" alt="Image"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/wallacegsr/fixers-booth" alt="License: MIT"></a>
</p>

<h3>
<a href="docs/install.md">Install</a> ·
<a href="docs/places.md">The places</a> ·
<a href="docs/your-agents.md">Your agents</a> ·
<a href="docs/security.md">Security</a> ·
<a href="#documentation">Docs</a>
</h3>

</div>

![The street at night: a café with a big teacup on its roof, lit windows for each job, and one agent waiting for permission](docs/images/street.jpg)

## What it does

It connects to [OpenCode](https://opencode.ai) and
[Hermes Agent](https://github.com/NousResearch/hermes-agent), or to just one of them.
Each job is a person at a desk, and the lights around them show how it's going.

- **Shows who needs you.** Cyan is working, yellow needs you, blue is paused, red
  stopped with an error and green is finished. Click a lit window to go to that agent.
- **Lets you steer.** Approve a command once or deny it with a reason, add
  instructions, a screenshot or a document, comment on the lines a job changed, and pause,
  resume or stop one job or all of them.
- **Helps you write.** Type `@` to name a file in the project and `/` to run a command of
  OpenCode.
- **Shows what they made.** Open the screenshots an agent names, and the app it works on,
  next to its answer.
- **Tells you when you're needed**, in your browser, or on your phone through ntfy or Home
  Assistant.
- **Keeps planning, building and reviewing apart**, each in a place of its own with
  its own model. A job can go on with another one when a limit is reached.
- **Turns an idea into jobs.** Hermes splits it up, you put the jobs on the board and start
  them in OpenCode when you like.
- **Has a board.** Write prompts down for later and drag them to an agent when it's time,
  or let them start by themselves, once or every day.
- **Looks after your projects.** Clone, branch, commit the files you pick, push, and open
  a pull request, without an agent.
- **Watches your subscriptions.** Bars show how much of your Claude, ChatGPT or Copilot
  plan is used, and **Usage** what each model cost.
- **Uses no tokens itself.** It never calls a model: it reads how things stand, and
  passes on what you press.

> **Status: early.** Built and tested with OpenCode 2.6.7 and 2.7.0. The Hermes side is
> written from its documentation and source, and tested against a stand-in.

## The three places

| | For | Where | Rules |
|---|---|---|---|
| <img src="web/plan.svg" width="24" height="24" alt=""> **Plan** | Plans, research and questions | **The Steep End**, the café out front | Can't edit files, and asks before a command that does more than read |
| <img src="web/build.svg" width="24" height="24" alt=""> **Build** | Features, fixes, tests and docs | **Chrome & Tonic**, the bar inside | Your own OpenCode rules |
| <img src="web/review.svg" width="24" height="24" alt=""> **Review** | Looking over code and changes | **Neon & Nori**, the ramen and sushi place in the alley | Can't edit files, and asks before a command that does more than read |

<table>
  <tr>
    <td><img src="docs/images/bar.jpg" alt="Chrome & Tonic: agents at their desks around a neon bar"></td>
    <td><img src="docs/images/alley.jpg" alt="Neon & Nori: a noodle counter under a train line, in the rain"></td>
  </tr>
  <tr>
    <td align="center">Chrome & Tonic</td>
    <td align="center">Neon & Nori</td>
  </tr>
</table>

A plan goes to Build with one click, a build to Review, and what the review found back to
Build. Each place can have a model of its own, and so can Hermes: pick them on the page, and
add your own Ollama there too. [The three places](docs/places.md) has the rest, down to
what the koi mean.

## Getting started

**Look around first.** The demo uses made-up data and connects to nothing. It needs
Node 24 or newer:

```sh
git clone https://github.com/wallacegsr/fixers-booth.git && cd fixers-booth
npm ci --ignore-scripts
npm run demo
```

Then open <http://localhost:8700>.

**Run it for real.** Fixer's Booth is one small container beside OpenCode and Hermes:

1. Copy the `booth` service from [compose.example.yaml](compose.example.yaml) into the
   stack that runs them, and set its variables.
2. Turn on the Hermes API, and copy the plugin to OpenCode.
3. Open the address you set as `BOOTH_URL`, and sign in.

[Installing Fixer's Booth](docs/install.md) goes through each step, with Docker Compose
or Portainer. The image is `ghcr.io/wallacegsr/fixers-booth`, for amd64 and arm64.

It speaks plain HTTP and is published on `127.0.0.1`: put it behind HTTPS before you open
it from another machine.

## Your server stays yours

- **The browser never gets your OpenCode password or Hermes key.** It can only ask for a
  fixed list of actions.
- **There is no "always allow".** An approval counts once. In a review, it also covers
  exactly the same command later on.
- **The page loads nothing from other sites**, and there is no tracking. Alerts to your
  phone are off until you give them an address.
- **What agents write is neither saved nor logged.** Fixer's Booth keeps the board, your
  choice of models, and which jobs you have seen.

Whoever signs in can tell your agents what to do, so read [Security](docs/security.md)
before you open it to more than your own machine.

## Documentation

- [Installing Fixer's Booth](docs/install.md): Docker Compose and Portainer, HTTPS,
  updating, your Claude subscription, signing in to Git, alerts on your phone, all
  settings
- [The three places](docs/places.md): what the colours and lights mean, what each place
  is for, choosing models, finding your way around
- [Working with your agents](docs/your-agents.md): starting and steering jobs, the activity
  window, the board, history, alerts
- [Previews](docs/previews.md): looking at screenshots and at the running app
- [Projects](docs/projects.md): cloning, branches, commits and pushes
- [Usage and tokens](docs/usage.md): where the bars get their numbers, and how to spend
  less
- [Security](docs/security.md): what is protected, how, and what isn't
- [Troubleshooting](docs/troubleshooting.md): when something looks wrong, and known
  limits
- [Development](docs/development.md): running it from source, the tests, how it's put
  together
- [Reporting a security problem](SECURITY.md)

## Licence

[MIT](LICENSE). Includes [three.js](https://threejs.org), also MIT.
