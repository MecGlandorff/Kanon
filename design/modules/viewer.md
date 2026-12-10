---
kind: service
role: serves the design as a live page
status: built
uses:
  - design-folder: watches for changes
  - browser: opens app-mode windows
---
## Responsibility
Serve the design as a live page in a standalone window: overview, module
detail, questions, decisions, slices, flows. Each view has its own URL.
A flow is shown first as a picture of its parts that the engineer walks
through step by step, with what the design says about a part one click
away. A part with a flow of its own is a way into that flow's picture.
Under it the flow figure shows every step, the open questions that wait on the
engineer, and what changed in steps, stage headings and questions since the
engineer last marked the design as seen, or since the window opened.

## Interface
- in: started by runtime on a port derived from the repository path
- out: HTTP on localhost, plus server-sent changed-path and model events
- views and routes: see [viewer commands](../../docs/reference.md#four-commands)
- flow figure, navigation and live edits: see [nested flows and stages](../../docs/reference.md#nested-flows-and-stages)
- the baseline for "changed" is kept in the window's session storage, per design folder

The `/events` stream sends `event: model` with the same JSON snapshot as
`/model` on connection and each update. Unnamed events keep carrying changed
file paths. The page renders model events without fetching `/model`.

## Failure behavior
No Chromium-family browser: open a normal tab and say so. Port taken: take the
next one and print it. Pages reconnect on their own after a restart.
Deliver the current model over the live connection on initial connection
and reconnection, so edits made while it was opening are not missed and
updates need no additional browser connection.

## Implementation evidence
Implemented in `runtime/src/viewer/server.js` and `page.html`, with the
bundled Mermaid asset under `runtime/vendor/`. The authorized v2 build and
its browser validation are recorded in `KANON_V2_BUILD.md`, Report. HTTP,
live updates, navigation, offline assets, and reconnect behavior were tested
on macOS. Native Windows and Linux browser launches remain unverified.
The initial-connection refresh bug was reproduced in Chrome, then verified
fixed on 2026-09-13. Its regression test is `test/viewer-client.test.js`;
all 25 tests passed on Node 20.0.0.

The picture of a flow is placed by `runtime/src/figure.js` and drawn by
`viewer/figure.js`: `test/figure.test.js` covers the placing, on three
thousand random flows and on the flows of this repository, and
`test/flow-viewer.test.js` the walk through the steps, the click on a part
and the step that stays chosen across a live edit. It was looked at in
Chrome on Windows on 2026-12-09, light and dark, on three designs; no flow
there has more than seven parts. Other browsers, a screen reader and how a
flow of twenty parts reads are unverified.

Going into a part is in `runtime/src/flow.js` (`insideTrail`);
`test/flow-viewer.test.js` covers the links into a part on a minimal
document.

The flow figure is drawn by `flows.js` and `flows.css`. The comparison with
the design as last marked seen, the grouping and the addresses are in
`runtime/src/flow.js`. On 2026-12-09 this figure replaced the process-block
renderer of 2026-09-14 (D-016). `test/flow.test.js` covers the comparison,
`test/flow-viewer.test.js` the drawing on a minimal document, and
`test/viewer-client.test.js` the page: marks across a live edit and a
reload, mark as seen, one baseline for each design folder, and the count
that goes to the first mark. The full local suite ran on Node 24.16.0 on
Windows: 94 tests, 92 passed, 2 skipped, none failed.

The built page was also checked in headless Chrome on Windows, at window
widths from 750 to 1500 pixels, in light and dark, on a trial design, on a
design with flows nested four deep and on this design: live edits, a reload,
mark as seen, and keyboard focus across an update. Not checked: other
browsers, macOS and Linux, a screen reader, and printing. Three rounds of
blind review of the built page changed how steps, headings and questions
are paired and where the bars stand. The engineer approved a sketch of the
figure on 2026-12-08 and had not yet seen the built page when this was
written.

## Open questions
- [x] Vendor Mermaid or load it from a CDN with a vendored fallback? Answer: bundle Mermaid locally, with no runtime CDN access, as required by the accepted build packet. See D-010. (blocks: viewer-v1)
