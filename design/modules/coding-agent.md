---
kind: agent
role: builds one slice from its packet
status: agreed
uses:
  - design-folder: reads one handoff packet, writes one Report section
---
## Responsibility
Build one slice from its packet, in either host, without the skill. Report
what was built, deviations, and new questions in the slice's Report section.
Started by the viewer for one question from the page, answer it about one
part with tools that only read, or add the inside of that part to the
design when the engineer asks for that.

## Interface
- in: design/handoffs/<slice>.md
- out: the Report section of design/slices/<slice>.md
