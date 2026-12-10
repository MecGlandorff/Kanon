# Decisions

## D-001 · 2026-09-12 · Text is authoritative, the diagram is derived
Scope: design-folder, runtime, viewer
Decision: Module files are the source of truth. The overview is generated from their uses lists. Only flows are hand-written Mermaid.
Why: Agents edit text natively, it diffs in pull requests, and a generated diagram cannot drift from the specs.

## D-002 · 2026-09-12 · The viewer is a standalone window
Scope: viewer, browser
Decision: The viewer opens in a browser app-mode window, one per view, movable to another screen.
Why: Mermaid has no terminal renderer, and the engineer wants the design on a second screen while working in the terminal.

## D-003 · 2026-09-12 · Zero runtime dependencies
Scope: runtime, viewer
Decision: Plain Node with no npm dependencies. Browser assets are vendored; Mermaid loads from a CDN only as a fallback.
Why: Both hosts load the plugin from a directory; install steps and lifecycle hooks are a liability.

## D-004 · 2026-09-12 · Flat frontmatter instead of YAML
Scope: runtime
Decision: Frontmatter supports scalars, inline lists, and lists of scalars or single key-value pairs. Nothing nested.
Why: A YAML parser is a dependency or a lot of code. The subset covers every field the format needs.

## D-005 · 2026-09-12 · The design folder is visible
Scope: design-folder
Decision: Design files live in design/ at the repository root, not in a hidden folder.
Why: The design is reviewed in pull requests like code, and coding agents should find it without being told.

## D-006 · 2026-09-12 · Flows are a numbered Steps list, rendered as a route over the map
Scope: runtime, viewer
Supersedes: D-001
Decision: A flow is written as steps, `a -> b: text`, with `xK` for fan-out and `repeat from N until` for a loop. Kanon renders it as the overview with edges numbered in step order. No hand-written Mermaid.
Why: The map shows who touches what; the route shows order, loops, and fan-out on the same picture. That is what makes an agentic system easy to hold in your head, and a steps list is trivial for agents to write and for people to read.

## D-007 · 2026-09-12 · Kinds are shapes only
Scope: runtime, viewer
Decision: `kind` is one of agent, human, tool, store, external, trigger, service, library, and only changes the node shape. Loops and bounds live in flows, not module files.
Why: Non-LLM systems must fit the same format, and module files must stay lean.

## D-008 · 2026-09-13 · Build in the terminal with a continuously updated visual map
Scope: skill, viewer
Decision: The core experience is working with the agent in the terminal while Chrome keeps showing the system as it changes. The agent maintains the design files during that work, and the viewer renders their current contents.
Why: The engineer explicitly identified continuous terminal work with updating Chrome visuals as the goal. Design review and handoff support that experience.

## D-009 · 2026-09-13 · Reconcile the accepted v2 cycle policy
Scope: runtime
Decision: Dependency cycles produce neither an error nor a warning in the v2 checker. Dedicated cycle detection remains deferred.
Why: KANON_V2_DESIGN.md, The checker, explicitly defers cycle detection; the accepted KANON_V2_BUILD.md error list and its Checking report implement that scope. The original build preserved the question as a blocking example; it is now reconciled with the accepted specification.

## D-010 · 2026-09-13 · Keep the viewer offline with bundled assets
Scope: runtime, viewer
Supersedes: D-003
Decision: Keep the dependency-free Node runtime and bundle Mermaid locally. The viewer makes no runtime CDN requests.
Why: The accepted KANON_V2_BUILD.md Ground rules prohibit network access at runtime. Its Offline assets report records why this takes precedence over the earlier fallback wording in D-003.

## D-011 · 2026-09-13 · Reconcile file-based handoffs
Scope: skill, runtime, coding-agent
Decision: Generate design/handoffs/<slice>.md and give the coding agent its file path under the engineer's implementation request.
Why: KANON_V2_DESIGN.md, Handoff, and the accepted KANON_V2_BUILD.md handoff command both specify a generated file. The existing skill and runtime already follow that choice.

## D-012 · 2026-09-13 · Reconcile the single shared skill
Scope: skill
Decision: Keep one Kanon skill shared by Claude Code and Codex, covering live design work and optional handoffs.
Why: The accepted KANON_V2_BUILD.md Goal explicitly specifies one skill for both hosts. Both plugin manifests point to that shared skill directory.

## D-013 · 2026-09-13 · Reconcile known answers during normal work
Scope: skill
Decision: The agent automatically records and closes questions already answered by the engineer's accepted instructions, specs, or decisions, citing the source and explaining the update. It asks only for unresolved choices that affect the work.
Why: The engineer asked for automatic maintenance of the question list while using the live map. Reusing an existing answer preserves their authority without asking them to repeat it; implementation alone does not supply approval.

## D-014 · 2026-09-13 · Reconcile verified implementation during normal work
Scope: skill, runtime, viewer
Decision: After authorized implementation, the agent checks the implementation and supporting results, records affected modules as built with evidence, and keeps unverified behavior or unresolved deviations explicit. It does this during normal work without a separate sync request.
Why: The engineer found that the implemented skill, runtime, and viewer still appeared as proposed. The original build preserved their statuses as a demonstration, and the later workflow retained a manual sync step. The current live map must reflect the authorized work already completed; a build record does not grant approval for new choices.


## D-015 · 2026-09-14 · Explore connected process blocks with explicit inner flows
Scope: runtime, viewer, skill
Supersedes: D-006
Decision: The viewer draws flows as connected process blocks, with optional Markdown headings grouping adjacent steps, copyable readable IDs, and step-level (flow: name) references that open inner flows under breadcrumbs. Main flows have no incoming references. Missing references and nesting cycles are errors; module dependency cycles remain allowed. The CLI Mermaid route export stays available.
Why: The engineer rejected the sequence-diagram prototype and approved the compact connected-box demo, then requested its implementation and PR through no-mistakes. They also asked why only one step opens an inner flow: grouping exposes existing steps, while only an explicitly authored reference creates a subflow link.

## D-016 · 2026-12-08 · Draw a flow as one figure that shows what waits on the engineer and what changed
Scope: viewer, skill
Supersedes: D-015
Decision: The viewer draws a flow as one figure that reads down the page: steps grouped under a heading share a box, called a stage on the page, an ungrouped step has its own, and every step is visible; arrows join the boxes and a bracket spans a loop. An inner flow opens in place under the step that references it and keeps its own address. Each mark has one meaning. In the figure the one accent colour marks a question from the agent: an open question that cites a step ID such as `#flow.3` sits beside that step, every open question is on the Questions for you page, those that cite no step are also listed under a main flow on the overview, and the title block gives both counts. A thick bar, in the left margin for a step or heading and on the note for a question, means changed since the engineer last marked the design as seen, or since the window opened: steps, stage headings and questions are compared by what they say, steps and headings are matched by wording and not by number, the earlier wording of a step or heading stays visible, and a removed step, heading or question and an answered question stay until marked as seen. Which stage a step is in is not compared. That baseline lives in the browser window; the viewer still writes nothing to the project. The rest of D-015 stands: headings group adjacent steps, IDs are readable and copyable, only an authored `(flow: name)` reference creates an inner flow, main flows have no incoming references, missing references and nesting cycles are errors, and the CLI route export stays.
Why: The engineer judged the earlier view to look machine-made and did not understand the label "open questions". Blind first-time readers agreed and found totals that did not add up. Research on monitoring displays and on reading diagrams says a mark helps only where it shows what needs the person, a change must say what, from what and when, and a small flow should show every step. Boxes run down the page because a row leaves no room beside a step for a note. The engineer approved the revised figure on 2026-12-08 and asked for it to be built. Blind reviewers of the built page then found change marks that paired the wrong steps and bars that were lost among the box lines, so steps are paired by the words they share and the bars stand in the margin. A second blind round found marks that gave an unrelated step as the earlier wording, so a step is taken for a rewording of the one in its place only when the two share half their words, and otherwise shows as removed and new. A third round found a stage that kept its title shown as new and removed, and times that restarted when a step was reworded again, so a heading is known by its title and a difference by what was there before.

## D-017 · 2026-12-09 · Show a flow first as a picture of its parts
Scope: viewer, runtime, skill
Decision: Above the steps of D-016, the page of a flow shows a picture placed from the steps and the module kinds alone. A box is a module that takes part and stands right of the module that first hands it something; an arrow is one step with its number, straight between boxes that face each other and otherwise turning through the free space between the columns, so that no arrow runs through a box; a `human`, and an `external` module that starts the flow, stand outside on the left as notes of what they send and get; a loop is an arc over one module; a module that only takes part inside an inner flow is grey. The engineer walks through the steps with two buttons or the arrow keys, and a click on a box shows what the design says about that module. A module can carry a one-line `role` for its box. The overview is the first main flow with a tab for each other one, and Flows is no longer a separate entry in the navigation. D-016 stands for the steps as text; what changed is marked there only, and the picture marks only the steps that a question cites.
Why: A blind first-time reader of the D-016 page on a real chess engine found that it did not show quickly how the system works: the first screen was text, and the module map was a separate page. The engineer asked that it be clear at once how a system works, as in the figures of research papers, and that parts can be clicked to see more. Such figures keep one reading direction, show few parts, number their arrows and carry one example through, and readers follow steps better at their own pace than in an animation. The engineer saw a hand-placed example on 2026-12-09, approved it, and corrected its there-and-back arrows, which are now two straight arrows. A trial then placed all fourteen flows of four designs with every step drawn and no arrow through a box. A blind review of the built picture found that this did not hold in general: in random flows an arrow led round under the boxes often ran through a box below it, slanted arrows printed their numbers on each other, and steps among people were not drawn. Arrows now run straight or through the gaps between columns only, every step has a mark, and a test places three thousand random flows without a fault. Not built: a part opening in place to show its inner flow, a real example value for each step, and asking the agent about a part from the page, which needs the engineer's decision because the viewer would then start an agent.

## D-018 · 2026-12-09 · Go into a part from the picture, and ask the agent about it there
Scope: viewer, runtime, skill, coding-agent
Decision: In the picture of D-017 a module that a step hands work to with `(flow: name)` is marked `+` and is a link into the picture of that flow, from every picture that reaches it. A module that only works inside another stands under the picture with the words "inside" and that module, is joined to it by a dotted line with the number of the step in which it works, and leads to the flow it works in. Under a chosen module hangs a bubble in which the engineer asks the coding agent that started the viewer about that module. The chosen step has such a bubble under it too, which states the step and moves along as the engineer walks through the steps; a click on the number of a step, or that number typed, chooses that step as the arrow keys do. The viewer starts the agent once for each question, in the repository, with tools that only read, and shows the answer in the bubble as an answer, not as design. For a module whose inside the design does not describe, the bubble offers to have the agent read the code and add it; only then may the agent write, and only under `design/`. An agent that cannot be kept to `design/` only answers: that is Codex, whose writing sandbox is the whole working tree. The viewer itself still writes nothing. Only the viewer's own page can ask: a request needs this origin, a token made at launch, and JSON. `view --agent` names the agent; without it the viewer uses Claude Code when it runs in a Claude Code session and offers nothing otherwise.
Why: The engineer saw the built picture of D-017 on 2026-12-09 and said that the flow of one chess move read as if the neural network did not exist: it stood in grey under the picture with no arrow to it. They asked to get into every part of a project from the picture, to have the coding agent load a part that is not there yet or ask first, and to talk to the agent about a part in a bubble and read the answer there. Tried the same day on a scratch copy of a chess engine with Claude Code: a question was answered in 13 seconds with file and line, and the inside of one module was added in 47 seconds as a flow that passes `check`; in a separate trial a write outside `design/` was refused. Codex answered a question through the same path in 88 seconds. A blind review of the built channel found no way for another site's page to ask, and found that an agent that could not start stopped the viewer, that a loaded flow could be hung under a step not handed to the module, and that Codex would have written anywhere in the working tree; the first two are corrected and Codex no longer loads. On 2026-12-10 the engineer said it was still unclear how the network and the engine memory fit in the loop, and asked for the bubble to come up at a handy place while walking through the steps; the dotted lines with the step number and the bubble under the chosen step answer that. The same day they asked that a click on a step's number go into the block it leads to. Built that way, a number did one of three things, depending on the step, and the engineer asked that a number always do what the arrow keys do; going into a module stays with the module itself. Not verified: whether a loaded flow is right beyond passing `check`; the page marks it as a change for the engineer to read.
