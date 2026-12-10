import { childTrail, citedSteps, flowHash, loopText, parentTrail, processBlocks } from '../flow.js';
import { renderFigure } from './figure.js';

// Draw one flow from its authored steps: first as a picture of its parts (figure.js), then every
// step as text. Nothing is inferred and nothing is written. In the text a box is a block of steps, a bracket is a loop, a note in the margin is a question that cites
// the step, and a bar is a difference from the design as the engineer last marked it seen.
export function renderFlow(container, { model, trail, copy, changes = [], opened = new Set(), picked = {}, agent = null, document = globalThis.document, environment = globalThis }) {
  const flow = model.flows.find(item => item.name === trail.at(-1).flow);
  const element = (tag, className = '', text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  // Authored text, with `literal names` set as code and an optional lead-in.
  const prose = (tag, className, text, lead) => {
    const node = element(tag, className);
    if (lead) node.append(element('b', '', `${lead} `));
    String(text).split('`').forEach((part, index) => node.append(index % 2 ? element('code', '', part) : part));
    return node;
  };
  const copier = (className, text, reference) => {
    const button = element('button', className, text);
    button.type = 'button';
    button.title = `Copy ${reference}`;
    button.setAttribute('aria-label', `Copy ${reference}`);
    button.addEventListener('click', () => copy(reference));
    return button;
  };
  const addAt = (grid, node, row, span = 1) => {
    node.style.setProperty('--row', row);
    node.style.setProperty('--span', span);
    grid.append(node);
    return node;
  };
  const bar = node => { node.className += ' changed'; return node; };
  const renumbering = change => change.renumbers ? '. The steps after it have new numbers.' : '';
  // What a step or heading was, in the numbers of the figure it is drawn in.
  const earlier = (change, prefix) => (change.moved ? `step ${prefix}${change.moved}` : change.loop ? loopText(change.loop, prefix) : change.was ?? '')
    + (change.stage ? ` (in stage ${change.stage}, removed with all its steps)` : '');
  const before = (change, prefix = '') => prose('p', 'flow-was', (earlier(change, prefix) ? `Until ${change.at}: ${earlier(change, prefix)}` : `New at ${change.at}`) + renumbering(change));
  const many = (total, word) => `${total} ${word}${total === 1 ? '' : 's'}`;

  // What to draw at each step ID: the open questions that cite it and the differences found there.
  const marks = new Map();
  const put = (reference, mark) => marks.set(reference, [...(marks.get(reference) ?? []), mark]);
  for (const question of model.questions) if (!question.checked) citedSteps(question.text, model).forEach(reference => put(reference, { kind: 'open', question }));
  for (const change of changes) change.places.forEach(reference => put(reference, change));
  const at = (reference, kind) => (marks.get(reference) ?? []).filter(mark => mark.kind === kind);
  // Every place inside a flow, through the flows its steps open, each flow once.
  const within = inner => {
    const places = [], flows = [inner];
    for (const next of flows) {
      places.push(`${next.name}.0`, ...next.steps.map(step => `${next.name}.${step.number}`));
      for (const step of next.steps) {
        const deeper = model.flows.find(item => item.name === step.flow);
        if (deeper && !flows.includes(deeper)) flows.push(deeper);
      }
    }
    return places;
  };

  const toggles = new Map(), boxes = new Set();   // boxes: whether the page has stages, lone steps or both
  // One flow as a grid: stage headings and steps are rows, a box encloses each block, a bracket
  // spans the steps that repeat, and what concerns a step sits beside it. A step takes three rows:
  // itself, its notes when the window is narrow (see flows.css), and its inner flow. The name
  // says where the figure sits on the page: the flows above it and its turn among the steps of
  // its parent that open the same flow, so an opened flow stays open when steps are renumbered.
  const figure = (shown, path, prefix = '', name = shown.name) => {
    const grid = element('div', 'flow-figure');
    grid.style.setProperty('--depth', path.length - trail.length);
    grid.style.setProperty('--number', prefix.length + String(shown.steps.at(-1)?.number ?? 0).length);
    const rows = new Map();
    const blocks = processBlocks(shown);
    let row = 1, lines = [];
    // A removed stage heading or step keeps a row, above or below the step the difference names:
    // a heading from the left edge of its box, a step in the text column behind a dash.
    const removed = (reference, above = false) => [...at(reference, 'stage-gone'), ...at(reference, 'gone')].filter(change => change.above === above).forEach(change => {
      const line = bar(element('div', 'flow-step'));
      if (change.kind === 'gone') line.append(element('span', 'flow-was', '–'), element('span'));
      line.append(prose('p', 'flow-was', `Removed at ${change.at}: ${earlier(change, prefix)}${renumbering(change)}`));
      lines.push(addAt(grid, line, row++));
    });
    for (const change of at(`${shown.name}.0`, 'flow')) addAt(grid, bar(prose('p', 'flow-was', `New flow at ${change.at}`)), row++);
    if (!blocks.length) removed(`${shown.name}.0`);
    for (const block of blocks) {
      if (block !== blocks[0]) addAt(grid, element('div', 'flow-next'), row++);
      const first = row;
      lines = [];
      boxes.add(block.title ? 'stage' : 'step');
      if (block.title) {
        const head = element('header', 'flow-stage-head');
        head.append(element('h3', '', block.title));
        if (block.summary) head.append(prose('p', '', block.summary));
        const change = at(`${shown.name}.${block.steps[0].number}`, 'stage')[0];
        if (change) bar(head).append(before(change));
        addAt(grid, head, row++);
      }
      if (block === blocks[0]) removed(`${shown.name}.0`);
      for (const step of block.steps) {
        const reference = `${shown.name}.${step.number}`;
        removed(reference, true);
        const line = element('div', 'flow-step');
        const number = copier('flow-number', String(step.number), `#${reference}`);
        if (prefix) number.replaceChildren(element('span', 'flow-prefix', prefix), String(step.number));
        const who = element('span', 'flow-who');
        if (step.type === 'transfer') {
          const names = [step.from, step.to].map(name => { const link = element('a', '', name); link.href = `#module/${encodeURIComponent(name)}`; return link; });
          who.append(names[0], ' → ', names[1], step.fanOut ? ` ×${step.fanOut}` : '');
        }
        const what = element('div', 'flow-what');
        what.append(prose('p', '', step.type === 'repeat' ? loopText(step, prefix) : step.text));
        const change = at(reference, 'step')[0];
        if (change) { bar(line); what.append(before(change, prefix)); }
        const notes = element('aside', 'flow-aside');
        for (const { question } of at(reference, 'open')) {
          const note = prose('p', 'flow-ask', question.text, 'For you');
          const fresh = at(reference, 'asked').find(item => item.text === question.text);
          if (fresh) bar(note).append(element('span', 'flow-was', ` New at ${fresh.at}`));
          notes.append(note);
        }
        let nested;
        if (step.flow) {
          const inner = model.flows.find(item => item.name === step.flow);
          const entry = element('p', 'flow-inner');
          if (!inner || path.some(item => item.flow === step.flow)) entry.textContent = `${step.flow} is missing or contains itself. Fix it in the design.`;
          else {
            const child = `${name}/${step.flow}/${shown.steps.filter(item => item.flow === step.flow && item.number < step.number).length}`;
            const link = element('a', '', step.flow);
            link.href = flowHash(childTrail(path, step));
            const toggle = element('button', '', opened.has(child) ? 'hide' : 'show here');
            toggle.type = 'button';
            toggle.setAttribute('aria-label', `${opened.has(child) ? 'Hide' : 'Show'} ${step.flow} inside step ${prefix}${step.number}`);
            toggle.addEventListener('click', () => { if (!opened.delete(child)) opened.add(child); draw(); toggles.get(child).focus(); });
            toggles.set(child, toggle);
            entry.append(link, `: ${many(inner.steps.length, 'step')} · `, toggle);
            if (opened.has(child)) nested = figure(inner, childTrail(path, step), `${prefix}${step.number}.`, child);
            else {
              const inside = within(inner).flatMap(item => marks.get(item) ?? []);
              const asked = new Set(inside.filter(mark => mark.kind === 'open').map(mark => mark.question)).size;
              const changed = new Set(inside.filter(mark => mark.kind !== 'open')).size;
              if (asked) notes.append(prose('p', 'flow-ask', `${many(asked, 'question')} inside ${step.flow}`, 'For you'));
              if (changed) bar(entry).append(` · ${many(changed, 'change')} inside`);
            }
          }
          what.append(entry);
        }
        if (notes.children.length) line.className += ' asks';
        for (const item of [...at(reference, 'answered'), ...at(reference, 'dropped')]) notes.append(bar(prose('p', 'flow-ask settled', item.text, `${item.kind === 'answered' ? 'Answered' : 'Removed'} ${item.at}`)));
        line.append(number, who, what);
        rows.set(step.number, row);
        lines.push(addAt(grid, line, row));
        if (notes.children.length) addAt(grid, notes, row);
        if (nested) addAt(grid, nested, row + 2);
        row += 3;
        removed(reference);
      }
      if (!block.title) lines[0].className += ' first';
      lines.at(-1).className += ' last';
      addAt(grid, element('div', 'flow-stage'), first, row - first);
    }
    const loops = shown.steps.filter(step => step.type === 'repeat' && step.fromStep < step.number && rows.has(step.fromStep));
    for (const step of loops) {
      const loop = addAt(grid, element('div', 'flow-loop'), rows.get(step.fromStep), rows.get(step.number) - rows.get(step.fromStep));
      loop.style.setProperty('--inside', loops.filter(other => other !== step && other.fromStep >= step.fromStep && other.number <= step.number).length);
    }
    if (!shown.steps.length) grid.append(element('p', 'empty', 'No steps yet. Add numbered steps to this flow.'));
    return grid;
  };

  if (trail.length > 1) {
    const breadcrumbs = element('nav', 'flow-breadcrumbs');
    breadcrumbs.setAttribute('aria-label', 'Flow breadcrumb');
    trail.slice(0, -1).forEach((part, index) => {
      const link = element('a', '', part.flow);
      link.href = flowHash(parentTrail(trail, index));
      breadcrumbs.append(link, ` › step ${part.step} › `);
    });
    container.append(breadcrumbs);
  }
  const title = element('h2');
  title.append(copier('', flow.name, `#${flow.name}`));
  container.append(title);
  const scenario = flow.sections.find(item => item.title.toLowerCase() === 'scenario')?.text;
  if (scenario) container.append(prose('p', 'flow-scenario', scenario));
  const stage = element('div');   // the picture, drawn last so that nothing after it can fail and leave its key listener behind
  container.append(stage);
  const host = element('section');
  host.setAttribute('aria-label', `Flow ${flow.name}`);
  const key = element('p', 'flow-key');
  // Notes hang in the margin without stretching the rows: one that would overlap the note above
  // starts lower, and the key makes room for a last note that runs past the figure.
  const settle = () => {
    let floor = -Infinity;
    for (const note of host.querySelectorAll('.flow-aside')) {
      note.style.setProperty('--drop', '0px');
      const { top, height } = note.getBoundingClientRect();
      const drop = Math.max(0, Math.ceil(floor + 4 - top));
      note.style.setProperty('--drop', `${drop}px`);
      floor = top + drop + height;
    }
    key.style.setProperty('--below', `${Math.max(0, Math.ceil(floor - host.getBoundingClientRect().bottom))}px`);
  };
  // The key names only the marks that are on the page.
  const draw = () => {
    toggles.clear(); boxes.clear();
    host.replaceChildren(figure(flow, trail));
    key.textContent = [
      boxes.size && (boxes.size > 1 ? 'A box is one stage, or one step outside a stage.' : `A box is one ${[...boxes][0]}.`),
      host.querySelector('.flow-loop') && 'A bracket spans steps that repeat.',
      host.querySelector('.asks') && 'A coloured step number with a note is a question from your agent: answer it in the terminal.',
      host.querySelector('.changed') && 'A thick bar marks what changed, with the earlier wording in grey under it.',
      'Click a step number or a flow name to copy its ID for your agent.',
    ].filter(Boolean).join(' ');
    settle();
  };
  container.append(host, key);
  draw();
  const observer = new environment.ResizeObserver(settle);
  observer.observe(host);
  const rest = flow.sections.filter(item => !['steps', 'scenario'].includes(item.title.toLowerCase()));
  if (rest.length) {
    const disclosure = element('details', 'flow-notes');
    disclosure.append(element('summary', '', 'Notes from the design'));
    rest.forEach(section => disclosure.append(element('h3', '', section.title), prose('p', '', section.text)));
    container.append(disclosure);
  }
  let picture = { destroy() {} };
  try { picture = renderFigure(stage, { model, flow, trail, state: picked, asks: number => at(`${flow.name}.${number}`, 'open').map(mark => mark.question), copy, agent, document, environment }); }
  catch (error) { stage.replaceChildren(element('p', 'diagram-error', `The picture of this flow could not be drawn: ${error.message}`)); }   // the steps below are the design; they stay
  return { destroy: () => { observer.disconnect(); picture.destroy(); } };
}
