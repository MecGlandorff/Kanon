## Scenario
Claude Code started the viewer on a chess engine. The engineer looks at the
picture of one move, clicks the part `search` and types in the bubble under
it: how does it decide to stop thinking? The answer appears in the bubble,
with the files and lines it was read from.

## Steps
### Ask
1. engineer -> browser: click a part and type a question in the bubble under it
2. browser -> viewer: the part, the flow, the chosen step and the question, with the token of this launch

### Answer
3. viewer -> coding-agent: start one run in the repository with tools that only read, and the question on standard input
4. coding-agent -> viewer: what it is reading, then the answer in sentences with file and line
5. viewer -> browser: each line as it comes
6. browser -> engineer: the answer in the bubble, marked as an answer and not as design

## Notes
For who may ask and what a run costs, see
[nested flows and stages](../../docs/reference.md#nested-flows-and-stages).

- With a step chosen and no part, the bubble stands under that step and the question is about the step.
- A request without this origin, the token or JSON is refused before step 3.
- For a part whose inside the design does not describe, the bubble offers to have the agent add it, when the agent can be kept to `design/`. Step 3 then also allows writing under `design/`, and the new flow reaches the page through refresh-view.
- Closing the page or the viewer stops a run that has not finished.
