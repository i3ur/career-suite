# Issue tracker: Linear

Issues and specs for this repo live in Linear: workspace [`i3ur`](https://linear.app/i3ur), team **Career Suite** (key `CS`). Use the Linear connector (MCP tools) for all operations. If it isn't connected, ask the user to connect it; don't file the issue on GitHub instead.

The roadmap is the [Roadmap project](https://linear.app/i3ur/project/roadmap-1bdf8e1ea2aa): its overview holds the principles and the gate for each phase, and its milestones are the phases.

## Conventions

- **Create an issue**: in team `CS`, status `Backlog`, inside the project it belongs to. Roadmap items go in Roadmap, with the milestone of their phase. Check for an existing issue first.
- **Read an issue**: by its identifier (`CS-141`) or URL, with the description, comments, sub-issues and relations.
- **List issues**: by project, or by team with a status or label filter. Follow the pages: a page holds 50 issues at most.
- **Make an issue a sub-issue of a parent**: set its parent issue.
- **Blocking**: use Linear's "blocked by" relation, not a line in the description. A ticket is unblocked when every blocker is completed or canceled.
- **Comment on an issue**: post a comment on the Linear issue.
- **Labels**: use the workspace's existing labels (`Feature`, `Improvement`, `Bug`, `ready-for-agent`). Ask the user before you create a new one.
- **Close**: comment with the explanation, then set the status: `Done` when the work is finished, `Canceled` when it won't be done, `Duplicate` when another issue covers it.
- **Refer to an issue** in commits, pull requests and docs by its identifier (`CS-141`), with a link in docs.

Linear is private and this repo is public: don't copy private details from an issue into a commit, a pull request or a doc.

## GitHub issues

The GitHub issues page stays on for feedback from people outside the workspace, who can't open Linear. They are not the tracker. When the user accepts one as work, create the Linear issue and link the GitHub issue from it.

Issues #4 to #29 moved to Linear on 24 December 2026. Each one has a comment that links to its Linear issue; #29 is now the Roadmap project's overview.

## When a skill says "publish to the issue tracker"

Create a Linear issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.
