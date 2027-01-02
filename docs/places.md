# The three places

- [Reading the scene](#reading-the-scene)
- [What each place is for](#what-each-place-is-for)
- [Choosing a model for each](#choosing-a-model-for-each)
- [Adding models to OpenCode](#adding-models-to-opencode)
- [Finding your way around](#finding-your-way-around)
- [The Steep End](#the-steep-end)
- [Chrome & Tonic](#chrome--tonic)
- [Neon & Nori](#neon--nori)

## Reading the scene

Each job is a person at a desk. Their screen, the lights around their seat and the sign
over their head show how it is going:

| Colour | Meaning                                                 |
| ------ | ------------------------------------------------------- |
| Cyan   | Working                                                 |
| Yellow | Needs you: a permission or a question                   |
| Blue   | Paused                                                  |
| Red    | Stopped with an error                                   |
| Green  | Finished, waiting on the side until you mark it as seen |

Drones are helpers (subagents), and the tank fills with the tokens used by the jobs shown.
Finished jobs sit apart from the active ones, and quiet ones doze in the seats that are
left.

## What each place is for

Each place is for one kind of work, with a model of its own. You choose when you start an
OpenCode job, and the place you are looking at is already picked.

|                                                                        | For                             | Where                                                   | Rules                                                                                       |
| ---------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| <img src="../web/plan.svg" width="24" height="24" alt=""> **Plan**     | Plans, research and questions   | **The Steep End**, the café out front                   | Has no editing tools, and asks before a command that [does more than read](#commands-that-only-read) |
| <img src="../web/build.svg" width="24" height="24" alt=""> **Build**   | Features, fixes, tests and docs | **Chrome & Tonic**, the bar inside                      | Your own OpenCode rules                                                                     |
| <img src="../web/review.svg" width="24" height="24" alt=""> **Review** | Looking over code and changes   | **Neon & Nori**, the ramen and sushi place in the alley | The same as Plan                                                                            |

The buttons at the top have these names and icons, and the list of agents shows the icon of
the place each one is in.

### From a plan to a build to a review

Work can go round with one click each time:

- A finished plan has **Build this**.
- A finished build that changed files has **Review this**. The review gets the list of those
  files, and is asked to check the code against what you wanted. OpenCode only knows which
  files changed in a project with Git, so the button isn't there in others.
- A finished review has **Back to Build**, to have fixed what it found.

Each puts the last answer in a new job for the same project. Nothing starts until you say so,
and you can change the text first, for example to leave out what doesn't need fixing. A
review works best before you commit, and with [another model](#choosing-a-model-for-each)
than the one that built it.

What you both said before that answer goes along too: your request, its files, your
answers to questions and why you denied something. That way a review also knows the plan.
What the agent read and what its commands printed does not go along. That is most of what a
job costs, so the new one reads the files it needs itself. When it gets too long, the middle
of the conversation or the oldest round is left out, and the new job says so. Pictures also
stay behind when OpenCode knows that the next model can't see them. Untick **Send the
conversation along** to send only the text you see.

Whatever looks like a key or password is replaced by `[hidden]`, in that answer and in what
goes along. The page says so before you start, and the new job is told too.

Once it has started, the button leads to the new job, such as **Open the build**. When the
first one gets a new answer, you can hand that on as well.

### Commands that only read

Under Plan and Review, commands such as `cat`, `sed -n`, `ls`, `find`, `grep`, `rg` and
`git diff` run without asking you, also several in one line or in a loop over some files. You
see them in the activity. Fixer's Booth checks the whole line against a fixed list, which
costs no tokens.

You are still asked when a line could do anything else, or when that isn't certain:

- commands that can do more than read, such as `npm test`, `npx tsc`, `python` and your
  own scripts
- a `>` that writes a file, `$(…)`, and most variables
- files outside the project, and those OpenCode asks about, such as `.env`
- a search that would also show a `.env` file, such as `grep -r` in a folder that has one.
  `rg` skips names that start with a dot, so it only stops for names such as `prod.env`

In a review, approving a command also covers exactly the same command for the rest of that
review and its helpers, so running `npm test` again doesn't ask you again. A change to the
line or its folder does, and so does a new review or a restart of Fixer's Booth. Under Plan,
you approve each command once.

Your own OpenCode settings come first. If they ask about a command, you are asked here too,
every time. What you picked **Allow always** for in OpenCode
[doesn't count here](security.md#what-agents-may-do).

Jobs that Hermes starts, or you start elsewhere, are under Build, or under Plan if they use
OpenCode's `plan` agent. Fixer's Booth can't add its rules to those.

## Choosing a model for each

**Settings**, below the picture, has the model and effort for Hermes and for each place. A
review by another model than the one that built it is more likely to see what that one
missed. Until you pick one, Hermes and OpenCode use their usual model. A change is for what
you start or ask from then on. A job that is already there can
[get another one](#another-model-for-a-job-that-is-already-there) too.

![Settings, with a model for Hermes and for each place](images/settings.jpg)

- **Hermes** offers what it is signed in to, and everything on the model server it uses. A
  model you just pulled in Ollama is there when you open Settings again. Your pick is for
  what you ask Hermes from Fixer's Booth.
- **Change Hermes' model server** gives Hermes another address, key and model. That becomes
  its own main model, also in Telegram and for its own schedules, without a restart. Hermes
  tries the server first, and nothing changes if it can't be reached or refuses the key.
  This needs [a few lines in your compose file](install.md#change-the-model-server-of-hermes)
  once.
- **Jobs that Hermes proposes** get the model of their place when you start them. For a job
  you tell Hermes to start itself, it's told which models you picked. That is a request, not
  a rule: a small model may forget it. The details of each job show the model it really
  uses.

### Another model for a job that is already there

Open the job, press **More** and then **Change model**. That helps when your subscription has
reached its limit halfway, when a job turns out harder than you thought, or when a cheaper
model can finish it. Only this job changes, and it remembers all it did so far.

- A working job uses the new model from its next step on, and you don't have to stop it. One
  that has ended uses it for your next request, such as "Go on".
- The new model first reads the whole conversation at full price, because what the old one had
  read before is no use to it. With a long job, that can cost more than it saves.
- If another company makes the new model, that company gets the whole conversation, with the
  code the agent has read.
- Helpers that are already at work keep the model they have.

## Adding models to OpenCode

Press **Add models to OpenCode** under **Settings**. No restart is needed.

- **Ollama** needs its address, which is filled in if Hermes uses one that OpenCode may
  reach too. Every model there that can chat is added, and ones you pull later show up by
  themselves. Give the same **context length** as `OLLAMA_CONTEXT_LENGTH` on your Ollama.
  Without it, OpenCode counts on all a model could read, and Ollama cuts off the start of
  a long conversation without saying so. After pulling a new model, add the address once
  more to set it for that one.
- **Another model server** is for anything that speaks the OpenAI language, such as LM
  Studio, vLLM or llama.cpp, with a key if it wants one. From version 2.6 on, OpenCode
  notices new models there by itself. With an older one, add the server again.
- **A provider, with a key** is for the likes of OpenRouter, Anthropic or OpenAI. To sign
  in with a plan instead, use `/connect` in OpenCode. For Claude, see
  [Use your Claude subscription](install.md#use-your-claude-subscription).

A server goes into OpenCode's own settings file, `opencode.json` or `opencode.jsonc` in
`~/.config/opencode`, and the rest of that file stays as it is. To take it out, delete its
part under `providers` there. A key goes to OpenCode's own store, and `/connect` removes
it. Both need OpenCode's home folder on a volume to last when its container is replaced. If
your compose file writes OpenCode's settings at every start, add the server there instead.

## Finding your way around

- **Back to the start.** Click the name at the top left to go to the street, which shows
  everyone, from wherever you are.
- **Tabs and doors.** Point at a place's tab, or at a door in the scene, to see what it is
  for and how things stand there. Every place has a door to the other two: click it to go
  there.
- **Nobody waits out of sight.** The list on the side always has every job, and a yellow
  number on a tab means that someone there needs you. With the list folded away, click
  **1 needs you** next to **Agents** to go to them, and once more for the next one.
- **The list leads you there.** Click an agent in the list to open their work and go to the
  place they are in. On the street you stay where you are, because it shows everyone: the
  one you picked lights up there.
- **Up close.** Click a lit window on the street, or the place under **More** in a job, to go
  to whoever is working on it. Click the place's tab to see all of it again.
- **Looking around.** Drag to turn the scene and scroll to zoom, or use the arrow keys and
  plus and minus.
- **All jobs at once.** To see all jobs in every place, turn that on under **Settings**.
- **On a phone.** Press **Scene**, below the picture, to fold it away and have more room for
  your agents. Press it again, or go to a place, to bring it back.
- **On a slow device.** **Fewer effects**, also under **Settings**, makes the picture lighter.

## The Steep End

Hermes runs all three places, and pours tea at the counter here. This is also the lookout
over all of them. Each has four windows upstairs, close to its own door: 茶 on the left for
the café, 酒 at the corner for the bar, and 麺 on the right for the restaurant.

- Click a window to go to whoever is working on that job, and to open its activity.
- The line above the windows and the light over each door show the most urgent status in
  that place, and a number such as +3 on its sign counts jobs without a window.
- The roof screen and the light on the street are about all jobs together.
- Each project is a koi over the vending machines, up to six, also when nobody works on it.
  More jobs make it bigger.
- While work is under way there is traffic, and the tea bag in the big cup goes up and
  down.
- Finished jobs of its own wait at the bus stop.

![The Steep End, with one agent waiting for permission](images/street.jpg)

## Chrome & Tonic

Hermes mixes drinks. Active jobs sit at the five desks and finished ones at the bar. A
drink goes round on the rail for each job that is running, up to three, and the board lists
who is up next. The curtain with 茶 on it leads to the café, and the shutter at the back
opens on the alley.

![Chrome & Tonic](images/bar.jpg)

## Neon & Nori

Hermes cooks the noodles. Active jobs sit at the counter and at the shrine of servers, and
finished ones wait on the bench. The train and the sushi belt run while there is work under
way, and a lit capsule window is a quiet job. The red gate under the train line leads to
the street, and the stairs at the other end of the alley go down to the bar.

![Neon & Nori](images/alley.jpg)
