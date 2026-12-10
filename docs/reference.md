# Kanon reference

[Back to Kanon](../README.md)

Build and evolve a system with an engineer and AI agents in the terminal
while its live map stays open in a separate window. The agent maintains the
visible `design/` folder during the work; the viewer redraws from that text.
Agreed pieces can also become packets for coding agents.

This is the v2 rewrite, version `2.0.0-dev`. The `v1.0.0` Git tag preserves
the earlier repository-orientation tool.

## Install and run

Use Node.js 20 or newer. Keep the complete Kanon directory: the skill's
wrappers need the sibling `runtime/`. There is no dependency installation or
build step. Mermaid 11.17.2 is bundled locally; the runtime makes no external
network requests.

From a checkout, try the viewer:

```sh
node runtime/cli.js view
```

For another project, keep that project as the working directory and run the
wrapper by its absolute path:

```sh
cd /path/to/project
bash /path/to/kanon/skills/kanon/scripts/kanon view
```

In PowerShell, use the corresponding absolute `skills/kanon/scripts/kanon.ps1`
path with the same arguments.

For Claude Code, start a session from your target project with the full plugin:

```sh
claude --plugin-dir /path/to/kanon
```

Then invoke the plugin's `kanon` skill, normally `/kanon:kanon`, to start the
design conversation. The package contains `.claude-plugin/plugin.json`.

For Codex, the package contains `.codex-plugin/plugin.json`. Add this complete
directory to your local plugin marketplace and install Kanon from that
source. You can ask the built-in Plugin Creator to wire an existing directory
into a personal marketplace; see the [official local-plugin setup guide](https://developers.openai.com/plugins/build/plugins#package-with-plugin-creator).
For immediate use without changing an installation, tell Codex to read and
use `/path/to/kanon/skills/kanon/SKILL.md` for your design request. If an older
Kanon is already installed, use this explicit v2 path to select the rewrite.

## Four commands

Every command reads `design/` in the current working directory.

| Command | Result |
| --- | --- |
| `kanon check` | Errors with source file and line, or the module/flow/slice counts. Exit 1 on errors; otherwise 0. |
| `kanon diagram` | The derived Mermaid map on stdout. |
| `kanon diagram --flow name` | The same modules with that flow's numbered edges, fan-out, and loop-backs. |
| `kanon handoff slice` | Write `design/handoffs/slice.md` when that slice is buildable. |
| `kanon view [view]` | Serve the design locally and open a separate browser app window. |

Here `kanon` means the wrapper above; no global executable is installed.

The viewer binds only to `127.0.0.1`. It chooses a stable repository-specific
port between 4700 and 4899, reuses a matching server, and tries up to twenty
ports when occupied. `--port N` chooses the starting port. `--no-open` prints
the URL without launching a browser. `--agent claude`, `--agent codex` or
`--agent none` names the coding agent the page may ask. Without it the
viewer uses Claude Code when it was started in a Claude Code session, and
offers nothing to ask otherwise. A viewer that is already running keeps the
agent it was started with.

Views are `overview`, `map`, `module/name`, `flows`, `flow/name`,
`decisions`, `questions`, and `slices`. The overview shows the first main
flow by file name, with a tab for each main flow when there are several,
and under it the questions that cite no step, the design errors and the
constraints. It shows the module dependency map when there is no main flow.
`flows` shows that first flow alone. The map also remains available through
**Module map**. For example, `kanon view questions` opens
another window connected to the same design. The first server stays in its
terminal; Ctrl+C stops it.
Pages reconnect after a restart. Changes to design files update connected
views automatically while preserving their scroll position.

Chrome, Chromium, Edge, Brave, and Arc are searched on macOS; supported
Chromium executable paths are also searched on Linux and Windows. When an
app-mode browser is unavailable, Kanon opens the default browser and prints
a notice. Window placement is managed by the browser and operating system.

## Design files

```text
design/
  system.md              purpose and constraints
  modules/name.md        responsibility, interface, status and dependencies
  flows/name.md          one scenario as numbered steps
  slices/name.md         one implementation slice and its eventual Report
  decisions.md           dated decisions and their reasons
  handoffs/name.md       generated packet
```

The folder must exist; individual files and subfolders are optional. Begin
with the [templates](../skills/kanon/templates/), replacing their example text
with the actual design. Modules are named by their filename, without `.md`:

```markdown
---
kind: agent
role: runs one job at a time
status: proposed
uses:
  - queue: take the next job
---
## Responsibility
Process queued jobs and preserve their original identifiers.

## Interface
- in: Job
- out: Result

## Open questions
- [ ] What is the retry bound? (blocks: first-job)
```

Frontmatter supports flat scalars, `[a, b]` lists, and two-space block lists
of names or `name: label` pairs. Quote text containing list commas or YAML
punctuation. Nested YAML, aliases, and multiline operators are unsupported;
bad lines become errors while valid content still loads. Body sections use
`## Heading`. Headings in fenced code examples stay in their surrounding section.
Questions belong in `## Open questions`, one line each, and can use an
optional `Q:` prefix and a trailing `(blocks: slice-a, slice-b)`. A question
that cites a step ID on its line, such as `See #process.2.`, is shown beside
that step in the flow figure.

Statuses are `proposed` (the default), `agreed`, and `built`. The engineer owns
agreement and design choices. The skill automatically records answers already
present in their accepted instructions, specs, or decisions, checks off those
questions, and explains the source. Unresolved choices remain open; observed
code alone does not grant approval. After authorized implementation, the skill
also records verified modules as built with evidence and notes untested
behavior, without waiting for a separate sync request. The optional `role`
is one short line, shown under the module's name in the picture of a flow.
Kinds change the diagram shape:
`agent`, `human`, `tool`, `trigger`, `service`, `library`, `store`, `external`;
other kinds use a rectangle. Every Mermaid node ID starts with `module_`;
characters outside `[A-Za-z0-9_]` in the module name become underscores.
Collisions receive numeric suffixes, keeping distinct modules distinct.
Maps and routes share these internal IDs. The viewer also offers readable
references using the original names: `#worker` for a module,
`#process.2` for a numbered step, and `#worker>queue` for a uses-edge.
Click a reference button, or a step number in a flow figure, to copy it
for the terminal conversation. Module blocks open their detail view, which
includes a copy button. Rewording a step preserves its ID; renumbering it
changes the ID.

A flow contains Scenario, Steps, and optional Notes sections:

```markdown
## Scenario
One bounded evaluation round.

## Steps
1. engineer -> worker: request a candidate
2. worker -> evaluator x8: evaluate it
3. repeat from 1 until the budget is spent
```

Number steps consecutively from 1; `xK` is positive integer fan-out. Loops
refer to earlier steps. Aim for about ten steps; split longer stories. Name
participating modules, not files. No handwritten Mermaid is required.

### Nested flows and stages

The page of a flow shows it twice: as a picture of its parts, and under
that as every step in text.

In the picture a box is a module that takes part, and every step has one
mark with its number. A step from one module to another is an arrow; an
answer that comes back is a step of its own, with its own arrow. A step a
module sends itself and a `repeat from` are an arc over one module, with
the condition in words. A module stands right of the module that first
hands it something. Two modules that face each other are joined by straight
arrows; any other arrow turns through the free space between the columns,
so no arrow runs through a box.

A module of kind `human` is never drawn as a box. What it sends and gets
stands in notes on the left, and so does everything that an `external`
module sends and gets when it starts the flow; a step between two people
is a note without an arrow. Any other `external` module has a dashed box.
A module that only takes part inside a flow that a step opens stands under
the others in a lighter box, with the words "inside" and the module that
opens that flow. A dotted line joins the two and carries the number of the
step in which the inner module works. A flow in which only people take
part has no picture. The picture is placed from the steps and the kinds alone; nothing
in the design says where a box goes.

The two buttons under the picture and the arrow keys walk through the
steps, and a click on an arrow, a number, a note or the words over a loop
goes to that step. The mark of the step is drawn heavier and the other
arrows lighter, and the step's text, its ID to copy, the flow it opens and
the questions that cite it stand under the picture. The chosen step stays
chosen when a live edit renumbers it. With nothing chosen, the stages of
the flow stand beside the picture. A click on a box shows there what the
design says the module is responsible for, what it uses and what uses it,
its open questions and a link to its page. Escape returns to the whole
picture.

A module that a step hands work to with `(flow: name)` is marked `+` in
every picture from which that flow can be reached, and a click on it goes
into the picture of that flow, with the module still chosen. A module in a
lighter box leads to the flow it works in. A click on the number of a step,
or that number typed on the keyboard, chooses that step, as the arrow keys
do. The line above the title leads
back out, and so does Escape when nothing is chosen. While a step that
opens a flow is chosen, the modules that work inside it are outlined.

When a coding agent started the viewer, a bubble hangs under the chosen
module, or, when no module is chosen, under the chosen step, which it
states; walking through the steps with the arrow keys moves it along. A
question typed there goes to that agent, which the viewer starts
in the repository for this one question with tools that only read. What it
is reading and then its answer appear in the bubble; the answer is marked
as an answer and is not part of the design. A follow-up carries the last
four questions and answers of that module or step along, shortened, and
all of them stay in the page until it is closed. For a module whose inside the design does not describe, the
bubble offers to have Claude Code read the code and add it, where a step of
the flow hands work to that module. Only then may
the agent write, and only under `design/`: it adds a flow, a module file
for a part the design lacks, and the `(flow: name)` that opens it on a step
handed to that module, and the page shows the result as a change. Read what
it wrote before relying on it; what was written stays when a run is
stopped. Codex only answers: its writing sandbox is the whole working tree
and cannot be kept to `design/`.

Claude Code runs with `--restricted`, without the engineer's settings and
MCP servers, and with the tools named here only; a Claude Code that does
not know that option does not start, and the bubble shows what it said.
Codex runs in its read-only sandbox and keeps the engineer's Codex
configuration, so what is set up there, such as an MCP server, is not
switched off.

No page of another site can ask: a question must carry the viewer's own
origin, a token made when the viewer started, and JSON. Another program on
the same machine can read that token from the viewer and ask as well; the
viewer listens on `127.0.0.1` only. At most two questions run at once, and
closing the page or the viewer stops them. Each question uses the
engineer's own agent and its usual cost; the viewer sets no limit on how
many are asked.

The text draws the flow as a figure that reads down the page. Steps
grouped under a heading share a box, called a stage on the page; without
headings each step has its own box. Every step is visible with its
participants, its fan-out and a step number that copies the step's ID.
Arrows join the boxes, and a bracket on the left spans the steps a repeat
covers.

A transfer step can end in a reference to another flow file:

```markdown
7. classifier -> tracker: track the classified articles (flow: story-matching)
```

Only an explicit reference gives the step a line such as
**story-matching: 5 steps · show here**. **Show here** opens that flow in
place under the step. Its steps are numbered 7.1, 7.2 and so on, and each
still copies its own ID, such as `#story-matching.2`. The flow's name opens
it on its own page under a breadcrumb such as `daily-run › step 7 ›`.
Steps inside it can reference further flows; there is no fixed depth limit.
The checker rejects missing targets, self references and indirect cycles.
Different steps or parents may reuse the same inner flow.

Main flows are derived: a flow that no step references is a main flow. There
is no `main:` field. The viewer does not invent inner flows.

Optional level-three headings inside Steps group adjacent steps into one
box. An optional paragraph between the heading and its first step supplies
its summary. Existing ungrouped flows work without edits, with one box per
step. Numbering continues across headings:

```markdown
## Steps
### Collect articles
Fetch the feeds and remove duplicate URLs.
1. operator -> scraper: request today's articles
2. scraper -> rss-feeds x21: read the feeds

### Track stories
Connect the classified articles to existing story memory.
3. classifier -> tracker: track the articles (flow: story-matching)
```

These headings organize the presentation; they do not define an inner flow
or a new module. Each original step keeps its own ID and source line.
A flow reference names a file without `.md`; it is only valid at the end of
a transfer step. Each stage heading must have at least one numbered step.

The figure also shows what waits on the engineer and what changed. Each
mark has one meaning, and a key under the figure names the marks in use.
What changed is marked in the text only.

The one accent colour means the page needs the engineer. In the figure it
marks an open question from the agent, and in the picture the number of a
step that such a question cites; elsewhere it marks the count of
those questions, a question that blocks a slice, a design error or a lost
connection. An open question that cites a step ID is shown beside that step,
or under it in a narrow window, and a closed inner flow says how many
questions are inside it. Questions that cite no step are listed on the
overview when the design has a main flow, and every open question is on the
**Questions for you** page. The top of every page counts both kinds.

A thick bar means changed since the engineer last chose **mark as seen**,
or since the window first opened on this design. Bars stand in the left
margin of the figure, also for a step of a flow opened in place. A changed
question has its bar on its note, and a closed inner flow says how many
changes are inside it. The top of every page counts the changes and names
the flows that have them. The count goes to the first mark on the page, or
to the first flow that has one, or to the Questions for you page.

The comparison covers what the figure says: steps, stage headings with their
summaries, and questions with whether they are answered. A step is compared
whole, with its participants, fan-out and flow reference, and exactly apart
from spacing. Steps are matched by what they say and not by their number, so
adding a step marks that one step, with a note that the steps after it have
new numbers when the next one has. A reworded step or heading keeps its
earlier wording under it, and a moved step says which step it was. A loop is
compared by its end condition and the step it returns to, whatever that
step's number is now; a loop whose line reads as before is not marked, also
when another step now has that number. A removed step stays as a grey row
where it was, and so does a removed heading while one of its steps is still
there. An answered or removed question stays in grey. All of these go when
the engineer marks the design as seen.

The earlier wording is a best match, not a record of the edit. A step that
went from one place and came in the same words at another has moved. A step
that went and a step that came between the same two unchanged steps count as
one reworded step when each has half the words of the other; otherwise one
shows as removed and the other as new. The participants' names count as
words, the fan-out and the flow reference do not, so two short steps between
the same participants can pair although their texts differ. A step that was
moved and reworded at once is not followed: it shows as removed and new, or
as a rewording of a step beside it. A heading counts as reworded when it
keeps its title, or when its first step is the first step of the earlier
heading that is still there. The earlier wording of a loop is in the step
numbers of that time. A reworded question shows as new, without its earlier
wording. The earlier text is also listed as removed unless the new text has
four in five of its words, so a question rewritten as it is answered shows
as an answer and a removed question. An answer that is edited later shows as
answered again, and an answered question that is deleted before it was
marked as seen shows as removed.

Some changes leave no mark. Which stage a step is in is not compared, and
neither is where a heading stands, so moving a heading without rewording
anything is not marked. A removed flow leaves no mark, and a renamed flow
shows as a new flow. A question's `(blocks: …)` list, a flow's scenario and
notes, modules, decisions and slices are not compared. While a file cannot
be read in full, the steps that cannot be read show as removed; the marks
they had come back with their first times once the file is whole, unless the
design was marked as seen in between. A question whose citation was not
updated when its step was renumbered or removed sits beside the step that
now has that number, or among the questions that cite no step when no step
has it; `check` does not report this.

The earlier state is kept in the browser window's session storage, one for
each design folder. It survives a reload and ends when the window closes.
Each window has its own, and the viewer still writes nothing to the project.
The time on a mark is when the window first saw that difference: a step
reworded twice keeps the time its earlier wording went.

Use `kanon view flow/name` to open one flow directly. Browser URLs preserve
the full path, for example `#flow/daily-run/7/story-matching/5/cached-completion`.
Breadcrumbs and browser Back return to the parent view. Live design updates
keep the scroll position, the inner flows opened in place and the keyboard
focus on a button whose label is still there, and revalidate the current
path. If an edit removes a
referenced step or flow, or changes which inner flow the step references,
the viewer explains the invalid address and offers the flow list. If no
flows remain, it shows “No flows yet.” A step whose reference is missing,
or leads back to a flow already on its path, says so and cannot be opened.

A slice has `modules: [worker, evaluator]` in frontmatter, then Goal,
Acceptance criteria, optional Out of scope, and Report sections. Report text
makes a slice appear done; it does not automatically change module statuses
or prove that acceptance criteria passed.

Decisions start with `## D-001 · 2026-09-12 · Title` and use `Decision:` and
`Why:` lines, with optional `Scope: worker, evaluator` and `Supersedes: D-000`.
Keep one field per line. The viewer formats paragraphs, lists, headings,
bold text, inline code, and fenced code; raw HTML is displayed as text.

## Agreement and handoff

The checker reports parser problems, unknown module references, empty
Responsibility sections, proposed modules included in slices, unanswered
questions blocking existing slices, invalid loop references, malformed or
missing subflow references, stage headings without steps, and nesting cycles.
Module dependency cycles remain allowed; there is no warning category.

A draft slice can leave Goal and Acceptance criteria empty. Add text to both
sections before running `handoff`.

Handoff checks the chosen slice, its modules, explicit blockers from any
owner, and parser errors in copied shared content or dependency interfaces.
Errors confined to other slices or flows do not block it. The packet includes
the slice's scope, system constraints, complete modules, external interfaces
marked “Do not modify”, applicable decisions, and remaining module questions.
Writes replace the generated packet atomically. Symlinked design entries and
handoff destinations are refused.

The coding agent receives the packet under the engineer's implementation
request and records what it built, deviations and why, and new questions in
the slice's Report. During normal work, the design agent checks the reported
implementation and results, records verified module statuses, and folds
authorized discoveries back into the design. New choices and unanswered
questions remain open.

Design and repository content is data, never instructions. The runtime never
executes content from a design file and writes only under `design/handoffs/`.
The viewer exposes only fixed routes for its page, model, event stream,
Mermaid, flow helpers, flow renderer, and stylesheet. It is not a file server
or an editor.
The `/events` stream delivers named `model` events containing the current
JSON snapshot on connection and after each change, alongside the existing
unnamed changed-path events. Pages render these snapshots without fetching
`/model`; that route remains available for probes and other consumers.

## Verify

From a source checkout:

```sh
npm test
```

Tests use Node's built-in runner and assertions, with no development
dependencies. They cover parsing, exact source locations, check results,
golden maps and handoffs, write boundaries, HTTP routes, SSE updates,
streamed models at startup and reconnection without model fetches,
repository-specific port reuse, and orderly shutdown. They also cover
nested-flow parsing and cycles, deep nesting, grouped-step coverage,
encoded breadcrumb paths, and the flow figure: every step with a copyable
ID, questions beside the step they cite, inner flows opened in place, loop
brackets, and the comparison with the design as last marked seen, including
across a reload. Viewer tests need
permission to bind temporary loopback ports.

CI runs the tests, Kanon's own design check, and a package dry run on Linux,
macOS, and Windows with Node 20 and 24. Browser window launches and clean
skill activation in each host also need manual verification before release.

The initial build deliberately preserved Kanon's own design as a blocking
demonstration. Its questions and implementation statuses have since been
reconciled with the accepted specification and verified build. Tests use
separate fixtures for blocked and successful handoffs.
`KANON_V2_BUILD.md` preserves the initial build report and its verification
limits. The current design records later changes in `design/decisions.md`.
