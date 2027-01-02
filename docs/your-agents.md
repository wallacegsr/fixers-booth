# Working with your agents

- [Starting a job](#starting-a-job)
- [From a big idea to jobs](#from-a-big-idea-to-jobs)
- [Steering it](#steering-it)
- [The activity window](#the-activity-window)
- [The board](#the-board)
- [Archived jobs](#archived-jobs)
- [History](#history)
- [Alerts](#alerts)

## Starting a job

Press **New job** and pick who gets it:

- **OpenCode** for work you can describe yourself, in a project you pick, to plan, build or
  review.
- **Hermes** for questions, and for a [big or vague idea](#from-a-big-idea-to-jobs).
- **Nobody yet** to keep it on [the board](#the-board) for later.

The project you picked last is filled in the next time. **Later…**, next to **Start**, is for
[a job that starts by itself](#start-it-later-or-again-and-again).

[The three places](places.md#what-each-place-is-for) explains those, and how to
pick a model for each and for Hermes.

Start a **New conversation** with Hermes, or send `/new`. Hermes then no longer sees what was
said before, and the old conversation stays under [History](#history). After a restart you
are back in the conversation you were in. Its other slash commands only work in its own apps.

## From a big idea to jobs

Tell Hermes what you want, such as "People should be able to pay with a gift card. Split
that up." It answers with jobs for OpenCode, each with a project, a kind of work and a
complete prompt. Nothing has started yet.

![Two jobs that Hermes proposes](images/jobs.jpg)

1. **Read them.** Ask Hermes to change what you don't like. It then proposes them again.
2. **Put them on the board**, one by one or all at once. They wait under To do, the first
   one on top. One that is there already isn't added twice.
3. **Drag one to OpenCode** to start it. A plan starts as a plan, a build as a build. Run one
   build at a time in a project, because two can change the same files. If one is at work
   there already, you hear that first.
4. **Carry on with the buttons**: [**Build this**, **Review this** and **Back to
   Build**](places.md#from-a-plan-to-a-build-to-a-review).
5. **Commit** under [Projects](projects.md) when you are happy with it.

For a project that doesn't exist yet, Hermes makes up a name. Make a folder with that name
under **Projects** first, and the card finds it.

Asking to "start" or "make" a plan, build or review in OpenCode should get you a proposal
too. If you ask for all three for the same work, Hermes should propose only the plan, because
the buttons take it from there.

Hermes is asked not to do that work itself, and not to start jobs either. Jobs it starts
can't ask you anything: OpenCode drops their questions and refuses what needs your approval.
If you do want that, for example when you are away, tell Hermes to run the job without you.
That only works if Hermes can reach your OpenCode. A small model may forget all this. Then
ask for "jobs for OpenCode, as job blocks".

## Steering it

- **Pause, resume and stop** one job with the buttons next to its name, or all of them below
  the picture. Pause takes effect before the next model call or tool call. A command that is
  already running finishes first.
- **Add instructions** for a job's next step, or for when it is done.
- **Take a message back** as long as the agent has not read it. Those wait above the box
  where you type, and one you take back returns to it, so you can change it. Its files
  don't come back with it.
- **Send files along**, such as a screenshot of what went wrong, a log or a Word document.
  Press **+ Add** or Ctrl+U, paste them, or drop them on the page. See
  [which files](#files-you-can-send-along).
- **Name a file, or run a command**, by typing `@` or `/`. See
  [how that works](#files-and-commands-of-a-project).
- **Approve something once, deny it, or deny it with a reason** so the job carries on
  another way: type why not, then press **Deny**. Pressing Enter only adds it as an
  instruction, which the agent reads once you have approved or denied. You see the whole
  command, or the lines that would change in a file. There is no "always allow", but in a
  review, approving a command covers exactly that command for the rest of it.
- **Answer questions** from both agents. Hermes doesn't wait for long, so its questions say
  until when.
- **Comment on what it changed.** On the **Changed files** tab, open a file and press the +
  at a line, or walk there with the arrow keys and press Enter. Your comments wait until you
  press **Send**, and go to the job as one message with the lines they are about. They are
  kept in the page only, so send them before you close it.
- **See what it left running.** An agent can leave a command running in the background, such
  as a server. It's shown below the name of the job, also when the job is finished.
  **Stop it** ends only that command. Stopping or archiving the job ends all of them.
- **Change its model**, under **More**, for example when a limit is reached. See
  [what that costs](places.md#another-model-for-a-job-that-is-already-there).
- **Press Agents** at the top of the panel to fold the list away, which leaves more room for
  the activity. What matters most stays next to it, such as **1 needs you**, and a click on
  that takes you there. Agents that are finished or idle share one line in the list. Press
  that line to see them.
- **Archive** takes an agent off the list once it's finished, failed or idle. **Archive all**
  does that for everyone on the shared line. Press **Undo** if it was too soon, or get one
  back later under [Archived](#archived-jobs). The card stays on the board.
- **Mark as seen** keeps a finished or failed agent in the list, but quietly. It leaves by
  itself after [12 hours](install.md#settings) without activity. Until you have marked it, it
  stays.
- **More**, below the name of a job, shows how long it has been running, its tokens, its
  helpers and where it sits.
- **Hide details** hides all titles, text and commands when someone is looking over your
  shoulder. **Show details** brings them back.
- **Open in OpenCode** and **Open in Hermes**, links under **More**, take you to their own
  web pages for anything else. Set
  [`OPENCODE_PAGE` and `HERMES_PAGE`](install.md#settings) to get them.

## Files you can send along

| File | What the agent gets |
| --- | --- |
| Pictures | The picture, made smaller if it's large. That costs fewer tokens and leaves out where a photo was taken. The model has to be able to see pictures |
| Text, such as notes, logs, JSON, CSV and code | The whole text |
| Word, Excel and PowerPoint (`.docx`, `.xlsx`, `.pptx`) | The text in it, with headings and tables, and hidden sheets and slides too. Layout, pictures and formulas are left out |
| PDF | The file as it is. Only OpenCode takes these, and the model has to be able to read them |

Up to eight files go along at once, about 10 MB together, with at most 400,000 characters of
text. That is about 100,000 tokens, which is more than many models can take. Put a large file
in the project folder instead and name it in your request. The agent then reads only what it
needs.

OpenCode and Hermes can't read other files this way, such as `.doc` and `.zip`. The page says
so when you add one. Save a document as `.docx` or PDF, or put the file in the project folder.

## Files and commands of a project

These work with OpenCode, in a new job, on a card and in the box below a job. **+ Add** has
them too, which is handy on a phone.

- **`@` finds a file.** Type a part of its name and pick one with the arrow keys and Enter, or
  click it. Pick a folder to look inside. Only the path goes into your text. The agent opens
  the file itself and reads what it needs, which suits large files and small models.
- **`/` runs a command**, when it comes first in your text. The list has the commands that
  come with OpenCode, such as `/review`, and [your own](https://opencode.ai/docs/commands/)
  from your settings or the project. What you write behind it goes along, so
  `/review main` compares with the branch `main`. A card with a command can wait on the
  board or start on a schedule.

A job keeps to the rules of its place, so in Plan and Review the agent still can't edit
files. But a command can have shell lines of its own that run
[without asking you](security.md#what-agents-may-do). While those take their time, the job
says **Getting /review ready**. It can also use another model than the one you picked. The
activity shows a command the way you typed it, and after a restart of Fixer's Booth as the
whole text that OpenCode made of it.

## The activity window

Answers show their headings, lists, tables and links the way the agent meant them. **Copy**
gives you the text as it was written. A link whose words differ from its address has the
site behind it, so you can see where it goes.

It works like a terminal. Enter sends and Ctrl+Enter starts a new line. The up arrow brings
back earlier prompts. Typing or pasting while the output is selected goes to the prompt,
and new output does not disturb text you are selecting. Steps, code and long texts fold
away, one by one or with **Collapse all**. Drag the left edge of the panel to make it
wider.

Open a step to see what the command printed, or the lines an edit changed. A step marked
**failed** says why when you open it. That's often harmless: the agent sees it too, and
usually tries again or goes another way. An error that stops the job has a red line of its
own.

The **Changed files** tab, next to **Activity**, lists everything an OpenCode job changed so
far, with the lines in each file. Fixer's Booth asks your agents for this when you look at it
and doesn't save it. Very long output shows its start and end.

The name of a screenshot in an answer is a link that [opens it](previews.md), next to the
answer.

![What a job changed, with a comment that waits to be sent](images/changes.jpg)

## The board

**Board**, next to the three places, shows prompts as cards in four lists: To do, Hermes,
OpenCode and Done.

![The board](images/board.jpg)

- **To do** is for prompts nobody has yet. Nothing is sent until you move them.
- **Drag a card to Hermes or OpenCode** to give it that prompt. OpenCode needs a project,
  and asks for one if the card has none. The card says if it is a plan, a build or a review.
  One that doesn't say becomes a build. Change it with ⋯.
- **Drag work that is under way** to the other agent and it is stopped first, after asking
  you. Only the prompt goes along, so the other agent starts from the beginning. Changes
  already made stay in the project.
- **Finished work moves to Done by itself.** Drag it back to an agent to use the prompt
  again. Failed and stopped work stays where it was. Each list keeps the last 80 cards that
  ended.
- **A card can start by itself.** See below.
- Everything you ask Hermes and every OpenCode job gets a card, also jobs that Hermes
  starts. **To board** next to an earlier prompt in the activity makes a new card from it.

On a touch screen, press a card for a moment before dragging. Without dragging, the ⋯ on a
card does the same.

### Start it later, or again and again

Under **New job**, or with ⋯ on a card, press **Later…**. Pick **Once**, **Every day**,
**Every weekday** or **Every week**, and the first time. The card waits under To do
until then, and starts as if you had moved it yourself: the rules of its place, approvals
and alerts are the same.

- A card that repeats stays under To do, and each time gets a card of its own. If the last
  one is still running, or waits for you, that time is skipped and the card says so.
- Dragging a card that repeats to an agent starts it once more and leaves the schedule as it
  is. To end the schedule, pick **Nobody yet**, move the card to Done or delete it.
- It also starts when another build is at work in the same project by then, because nobody may
  be there to ask.
- Fixer's Booth has to be running at that time, and so does the agent. If one of them is
  away, the card starts when both are back, up to an hour late. After that it is skipped:
  the card says why, and [your phone](#alerts) gets an alert if you set that up.
- The time follows the clock where you were when you set it, also in summer.
- Under Plan and Review a command that
  [does more than read](places.md#commands-that-only-read) asks you first, so a job that
  starts at night can be waiting for you in the morning.
- Every time is a new request and costs tokens like one. With Hermes it joins the
  conversation that is open then, so that gets longer.
- Files can't wait on the board. They only go along with something you start now.

Schedules you make in Hermes or OpenCode themselves are not shown here.

## Archived jobs

**Archived**, at the top of the panel, lists the OpenCode jobs that were archived here or in
OpenCode, the last one first. Open one to read what was said, with its steps and what they
printed. A long one starts at its latest part. Reading changes nothing and costs no tokens.

**Restore** puts a job back in the list of agents, where you can give it more to do.

The search box looks at titles only, and you can pick one project. The list has what was
started in the folder of that project itself. OpenCode keeps all of this, and deleting a job
for good is something you do there.

## History

**History**, on Hermes, lists your earlier conversations with it. Open one to read it, with
the steps it took and what they printed. Reading changes nothing and costs no tokens.

**Continue** goes back to that conversation, and your next request carries on there. Below
the conversation you see roughly how many tokens Hermes reads again with every request in
it, so you can decide whether a new one is cheaper.

The search box finds a conversation by its title, or by how your first request in it starts.
It doesn't look through everything that was said. The list goes back 200 conversations.

**Delete** removes a conversation from Hermes for good, after asking you first. Hermes can't
look it up later either. You can't delete the one you are in, or any while Hermes is working.
A few things [stay behind](security.md#what-is-kept-and-what-is-sent).

Only conversations that you started in Fixer's Booth are listed. What you do with Hermes in
a terminal or a chat app stays there.

![An earlier conversation with Hermes](images/history.jpg)

## Alerts

Alerts tell you when an agent needs you, finishes or stops with an error. There are two
kinds, both under **Settings**, and you can use them together.

**In this browser**, while you are looking at something else. A click opens that job. An
alert shows the agent's name and the job's title, never the command, and with **Hide
details** on only the name. They come from the open page and don't pass through a push
service, so keep a tab open. Browsers only allow them over HTTPS or on `localhost`, and
phones usually don't show them.

**On your phone**, through ntfy or Home Assistant, also when the page is closed. You
[set these up once](install.md#alerts-on-your-phone). They wait until nobody has touched the
page for a minute, and what you answered or saw by then is not sent. Such a message has the
agent's name and how it stands, such as "KITE needs your approval", and nothing about the
work. A scheduled card that could not start sends one too, without saying which card.
