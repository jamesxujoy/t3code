# Spaces

A space is one long-running effort with a single main chat. You talk to the main chat; it starts
threads in your projects, follows them, and tells you when they finish or need an answer.

Open **Spaces** from the bottom of the sidebar or the command palette, then choose **New space**.
Give it a name, a goal, and the projects it works in.

- Threads the main chat starts belong to the space, and so do the threads those start. The Spaces
  page lists them by whether they need you, are in progress, or finished their turn.
- When one of them finishes a turn or asks a question, the main chat gets a message and takes a turn.
  Those turns use your provider's limits like any other.
- Reports wait through a server restart. While the main chat is archived they are not kept, but the
  next one you open is told which threads exist.
- The space's folder, in `~/.t3/spaces`, holds its instructions (`AGENTS.md`) and what it remembers
  (`MEMORY.md`). Both are yours to edit. T3 Code writes `SPACE.md` from the goal and projects.
- Change the model, permissions or name of the main chat in the space's project settings. Deleting
  that project deletes the space; its threads stay in their own projects.

The threads run on the same machine, so work stops while its server is off.

Spaces are managed on web and desktop. The mobile apps show the main chat and the threads as ordinary
threads.
