# Projects

**Projects**, next to the board, lists the folders in your workspace with their branch,
changed files, and what there is to push or to get. From there you can:

- **Add a project**: clone a repository, or make a new empty one. `owner/name` means GitHub,
  and any `https` or `ssh` address works too.
- **Link a folder you already have** to a repository: open it in the list, type the address
  and press **Link to repository**. An empty folder gets the files. Files that are already
  there stay as they are; if the repository has one with the same name, nothing changes and
  it says so. A project with commits of its own can be linked to an empty repository, or to
  the one it came from.
- **Check for updates** and get them. Only if that needs no merge; otherwise it changes
  nothing and says so.
- Switch to another branch or create one.
- See what changed, line by line, **commit** all of it or only the files you tick, and
  **push**. It asks before a push, and before a commit with a file that often holds
  passwords or keys.
- **Open a pull request.** After you push a branch of your own to GitHub, a link takes you to
  the page there where you write one. Nothing is sent until you do that.
- Start a job there, or [look at the app](previews.md#the-running-app) while it runs.

![A project with changes, ready to commit](images/projects.jpg)

A commit of ticked files has those files as they are now, and leaves everything else as it
was. Once you have left a file out, files that turn up later start without a tick.

Git runs in the OpenCode container and no agent or model is involved, so it costs no
tokens. It never forces a push, throws away changes or deletes anything; ask an agent for
that, or for a merge. If an agent is at work in a project, it asks before changing anything
there.

**Only clone or link what you trust.** OpenCode also uses settings, instructions and
plugins that come with a project, and those can run commands.

Public repositories work right away. For private ones, and to commit and push,
[let the container sign in](install.md#let-git-sign-in).
