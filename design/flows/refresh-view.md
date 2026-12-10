## Scenario
Inside step 7 of live-work: a design edit reaches the existing browser window
through the model event stream. The active view, the step and the part
chosen in the picture, the inner flows opened in place and the scroll
position stay as they were.

## Steps
### Prepare the snapshot
1. viewer -> runtime: parse the current design, check references, and derive diagrams and main flows

### Deliver the update
2. viewer -> browser: send a named model event containing the current JSON snapshot

### Render the active view
3. browser -> browser: compare the latest model with the design as last marked seen, then render the active view
4. browser -> engineer: preserve the navigation path, opened inner flows and scroll position, and mark what changed

## Notes
For navigation errors and live-update behavior, see
[nested flows and stages](../../docs/reference.md#nested-flows-and-stages).
A stale render cannot replace a newer model; old layout observers are
disconnected.
