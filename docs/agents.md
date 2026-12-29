# Working with your agents

- [Starting a job](#starting-a-job)
- [Steering it](#steering-it)
- [The activity window](#the-activity-window)
- [The board](#the-board)
- [History](#history)
- [Alerts](#alerts)

## Starting a job

Start a job through Hermes, or straight in OpenCode in a project you pick, as thinking,
building or a quick order. [The three places](places.md#what-each-place-is-for) explains
those, and how to pick a model for each.

Start a **New conversation** with Hermes, or send `/new`. Its other slash commands only
work in its own apps.

## Steering it

- **Pause, resume and stop** one job or all of them. Pause takes effect before the next
  model call or tool call. A command that is already running finishes first.
- **Add instructions** at a job's next step, or for when it finishes.
- **Approve something once, deny it, or deny it with a reason** so the job carries on
  another way. You see the whole command, or the lines that would change in a file. There
  is no "always allow".
- **Answer questions** from both agents. Hermes doesn't wait for long, so its questions say
  until when.
- **Comment on what it changed.** Under **Changed files**, open a file and press the + at a
  line, or walk there with the arrow keys and press Enter. Your comments wait until you
  press **Send**, and go to the job as one message with the lines they are about. They are
  kept in the page only, so send them before you close it.
- **Hide details** hides all titles, text and commands when someone is looking over your
  shoulder.
- **Open in OpenCode** and **Open in Hermes**, a link on each job, take you to their own
  web pages for anything else. Set
  [`OPENCODE_PAGE` and `HERMES_PAGE`](install.md#settings) to get them.

## The activity window

It works like a terminal. Enter sends and Ctrl+Enter starts a new line. The up arrow brings
back earlier prompts. Typing or pasting while the output is selected goes to the prompt,
and new output does not disturb text you are selecting. Steps, code and long texts fold
away, one by one or with **Collapse all**. Drag the left edge of the panel to make it
wider.

Open a step to see what the command printed, or the lines an edit changed. Above the
activity, **Changed files** lists everything an OpenCode job changed so far, with the lines
in each file. Fixer's Booth asks your agents for this when you look at it and doesn't save
it. Very long output shows its start and end.

![What a job changed, with a comment that waits to be sent](images/changes.jpg)

## The board

**Board**, next to the three places, shows prompts as cards in four lists: To do, Hermes,
OpenCode and Done.

![The board](images/board.jpg)

- **To do** is for prompts nobody has yet. Nothing is sent until you move them.
- **Drag a card to Hermes or OpenCode** to give it that prompt. OpenCode needs a project,
  and asks for one if the card has none. The job goes to Chrome & Tonic unless you pick
  another kind of work on the card, with ⋯.
- **Drag work that is under way** to the other agent and it is stopped first, after asking
  you. Only the prompt goes along, so the other agent starts from the beginning. Changes
  already made stay in the project.
- **Finished work moves to Done by itself.** Drag it back to an agent to use the prompt
  again. Failed and stopped work stays where it was.
- Everything you ask Hermes and every OpenCode job gets a card, also jobs that Hermes
  starts. **To board** next to an earlier prompt in the activity makes a new card from it.

On a touch screen, press a card for a moment before dragging. Without dragging, the ⋯ on a
card does the same.

## History

**History**, on Hermes, lists your earlier conversations with it. Open one to read it, with
the steps it took and what they printed. Reading changes nothing and costs no tokens.

**Continue** goes back to that conversation, and your next request carries on there. Below
the conversation you see roughly how many tokens Hermes reads again with every request in
it, so you can decide whether a new one is cheaper.

Only conversations that you started in Fixer's Booth are listed. What you do with Hermes in
a terminal or a chat app stays there.

![An earlier conversation with Hermes](images/history.jpg)

## Alerts

**Alerts** tell you when an agent needs you, finishes or stops with an error. There are two
kinds, and you can use both.

**In this browser**, while you are looking at something else. A click opens that job. An
alert shows the agent's name and the job's title, never the command, and with **Hide
details** on only the name. They come from the open page and don't pass through a push
service, so keep a tab open. Browsers only allow them over HTTPS or on `localhost`, and
phones usually don't show them.

**On your phone**, through ntfy or Home Assistant, also when the page is closed. You
[set these up once](install.md#alerts-on-your-phone). They wait until nobody has touched the
page for a minute, and what you answered or saw by then is not sent. Such a message has the
agent's name and how it stands, such as "KITE needs your approval", and nothing about the
work.
