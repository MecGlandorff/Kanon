# Kanon

**Build in the terminal. Watch your system take shape.**

Invoke Kanon in Codex or Claude Code, put the live picture of your system on
your second screen, and keep building. Your coding agent maintains the design
as it works, and the page updates automatically.

Each flow is one picture: a box for each part, a numbered arrow for each step.
Walk through the steps, go into a part that has more inside, and ask your
agent about a part or a step in the bubble under it. Under the picture every
step stands in text, with your agent's questions beside the steps they cite,
marks on what changed since you last marked the design as seen, and step IDs
to copy back into the terminal.

![Kanon showing the flow live-work of its own design as a picture of its parts, with step 7 chosen and a bubble to ask Claude Code about that step](docs/images/kanon-live-work.png)

*Kanon's own design in Kanon: the flow `live-work` at step 7.*

## Get started

Requires Node.js 20 or newer. Clone Kanon:

```sh
git clone https://github.com/MecGlandorff/Kanon.git
```

[Set up Kanon for Codex or Claude Code](docs/reference.md#install-and-run),
then ask your agent from the project you're working on:

> Use Kanon for this project. Open the live map and keep it current as we build.

[Full reference](docs/reference.md)
