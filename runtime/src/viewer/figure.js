import { placeFlow } from '../figure.js';
import { childTrail, flowHash, insideTrail, loopText, parentTrail, processBlocks } from '../flow.js';

// Draw one flow as a picture of its parts. A box is a part, an arrow is one step with its number,
// an arc over a part is a loop, and a note on the left is what a person sends or gets. The reader
// walks through the steps or picks a part; `state` holds which, so the page shows the same after a
// live update. `asks` gives the open questions that cite a step. A part marked + has a flow of its
// own and is a link into it. Authored text reaches the page as text only.
export function renderFigure(container, { model, flow, trail, state, asks, copy, document, environment }) {
  const said = step => step && (step.type === 'repeat' ? `repeat ${step.text}` : `${step.from} ${step.to} ${step.text}`);
  // The chosen step is known by what it says, so it stays chosen when a live update renumbers it.
  const entered = state.enter?.flow === flow.name ? state.enter.part : null;   // the part that was clicked to get here stays chosen
  delete state.enter;
  if (state.flow !== flow.name) Object.assign(state, { flow: flow.name, step: null, part: entered, said: undefined });
  else {
    const kept = flow.steps.find(step => step.number === state.step);
    state.step = (said(kept) === state.said ? kept : flow.steps.find(step => said(step) === state.said) ?? kept)?.number ?? null;
    state.said = said(flow.steps.find(step => step.number === state.step));
  }
  const placed = placeFlow(model, flow);
  if (!placed) return { destroy() {} };
  if (!placed.parts.some(part => part.name === state.part)) state.part = null;
  const element = (tag, className = '', text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const prose = (tag, className, text, lead) => {
    const node = element(tag, className);
    if (lead) node.append(element('b', '', `${lead} `));
    String(text).split('`').forEach((part, index) => node.append(index % 2 ? element('code', '', part) : part));
    return node;
  };
  const shape = (tag, attributes) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  };
  const button = (className, text, act) => {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', act);
    return node;
  };
  const moduleOf = name => model.modules?.find(module => module.name === name);
  const times = step => step.fanOut ? ` ×${step.fanOut}` : '';
  const numbers = flow.steps.map(step => step.number);
  const show = number => { state.step = number; state.said = said(flow.steps.find(step => step.number === number)); update(); };
  // Before the first step and after the last is the whole picture.
  const go = by => { const at = numbers.indexOf(state.step) + by; show(numbers[at === -2 ? numbers.length - 1 : at] ?? null); };
  const pick = name => { state.part = state.part === name ? null : name; update(); };
  const human = name => moduleOf(name)?.kind === 'human';
  // The part whose inside this picture is: the one that the step above handed the work to.
  const above = trail.at(-2), handed = above && model.flows.find(item => item.name === above.flow)?.steps.find(step => step.number === above.step);
  const host = handed && (human(handed.to) ? handed.from : handed.to);
  // Every part a flow reaches, through the flows its steps open.
  const reach = name => {
    const found = new Set(), names = [name];
    for (const next of names) for (const step of model.flows.find(item => item.name === next)?.steps ?? []) {
      if (step.type === 'transfer') found.add(step.from).add(step.to);
      if (step.flow && !names.includes(step.flow)) names.push(step.flow);
    }
    return found;
  };


  const picture = element('div', `figure${entered ? ' figure-in' : ''}`);
  picture.style.setProperty('width', `${placed.width}px`);
  picture.style.setProperty('height', `${placed.height}px`);
  const drawing = shape('svg', { width: placed.width, height: placed.height, 'aria-hidden': 'true' });
  const heads = shape('defs', {});
  for (const tone of ['', '-on', '-off']) {   // the head of an arrow keeps its size when the arrow is drawn heavier
    const size = tone === '-on' ? 12 : 9;
    const head = shape('marker', { id: `figure-head${tone}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerUnits: 'userSpaceOnUse', markerWidth: size, markerHeight: size, orient: 'auto' });
    head.append(shape('path', { d: 'M0 0L10 5L0 10z', class: `figure-head${tone}` }));
    heads.append(head);
  }
  drawing.append(heads);
  const marks = [];   // everything that stands for a step: arrows, numbers, notes and the words over a loop
  const mark = (steps, name, node) => { marks.push({ steps, name, node }); node.addEventListener('click', () => show(steps[0])); return node; };
  const numbered = (number, at, text) => {
    const hit = shape('circle', { cx: at[0], cy: at[1] - 4, r: 11, class: 'figure-hit' });   // a number is small: this is the room around it that also takes the click
    hit.addEventListener('click', () => show(number));
    const label = mark([number], `figure-number${asks(number).length ? ' ask' : ''}`, shape('text', { x: at[0], y: at[1] }));
    label.textContent = text;
    drawing.append(hit, label);
  };
  for (const lane of placed.lanes) {
    drawing.append(mark([lane.step], 'figure-lane', shape('path', { d: `M${lane.points.map(point => point.join(' ')).join('L')}` })));
    numbered(lane.step, lane.at, `${lane.step}${times(lane)}`);
  }
  for (const link of placed.links) {   // a part that works inside another, joined to it with the step in which it does
    drawing.append(mark([link.step], 'figure-link', shape('path', { d: `M${link.points.map(point => point.join(' ')).join('L')}` })));
    numbered(link.step, link.at, String(link.step));
  }
  picture.append(drawing);
  for (const note of placed.notes) {
    const box = mark([note.step], 'figure-note', element('div'));
    box.style.setProperty('top', `${note.y}px`);
    box.style.setProperty('width', `${placed.noteWidth}px`);
    box.append(element('i', '', note.label), prose('p', '', note.text));
    picture.append(box);
  }
  const boxes = new Map(), deeper = new Map();
  for (const part of placed.parts) {
    const inside = insideTrail(model, trail, part.name);
    const name = `figure-part${part.grey ? ' grey' : ''}${part.outside ? ' outside' : ''}`;
    let box;
    if (inside) {   // a part with a flow of its own is a link into that flow
      deeper.set(part.name, inside);
      box = element('a', name);
      box.href = flowHash(inside);
      box.addEventListener('click', event => { if (!(event?.ctrlKey || event?.metaKey || event?.shiftKey)) state.enter = { flow: inside.at(-1).flow, part: part.name }; });   // not when it opens another window
    } else box = button(name, undefined, () => pick(part.name));
    box.id = `part:${part.name}`;   // the page gives the keyboard focus back by id after a live update
    for (const [side, value] of [['left', part.x], ['top', part.y], ['width', part.w], ['height', part.h]]) box.style.setProperty(side, `${value}px`);
    box.append(element('b', '', part.name));
    const role = moduleOf(part.name)?.role;
    if (part.grey) box.append(element('span', '', `inside ${part.inside}`));
    else if (role) box.append(element('span', '', role));
    box.title = inside ? `See inside ${part.grey ? part.inside : part.name}: ${inside.at(-1).flow}` : role ?? '';
    if (inside && !part.grey) box.append(element('i', '', '+'));
    boxes.set(part.name, box);
    picture.append(box);
    const loops = placed.loops.filter(loop => loop.part === part.name);
    if (!loops.length) continue;
    const words = element('div', 'figure-loops');
    words.style.setProperty('left', `${part.x}px`);
    words.style.setProperty('bottom', `${placed.height - part.y + 26}px`);
    for (const loop of loops) {
      const x = part.x + 14 + loop.turn * Math.min(30, (part.w - 54) / Math.max(1, loops.length - 1));
      drawing.append(mark(loop.steps, 'figure-lane', shape('path', { d: `M${x + 26} ${part.y}C${x + 26} ${part.y - 26} ${x} ${part.y - 26} ${x} ${part.y}` })));
      const line = mark(loop.steps, `figure-loop${loop.steps.some(number => asks(number).length) ? ' ask' : ''}`, prose('p', '', loop.text, `${loop.steps.join('–')}${times(loop)}`));
      line.title = loop.text;
      words.append(line);
    }
    picture.append(words);
  }

  const side = element('aside', 'figure-side');
  side.setAttribute('aria-label', 'About this flow');
  const turns = element('div', 'figure-steps');
  const now = element('div', 'figure-now');
  const back = button('figure-turn', '‹', () => go(-1)), on = button('figure-turn', '›', () => go(1));
  back.setAttribute('aria-label', 'Previous step');
  on.setAttribute('aria-label', 'Next step');
  turns.append(back, on, now);
  const blocks = processBlocks(flow);
  const range = block => `${block.steps[0].number}${block.steps.length > 1 ? `–${block.steps.at(-1).number}` : ''}`;
  let copier;

  function update() {
    const step = flow.steps.find(item => item.number === state.step);
    for (const { steps, name, node } of marks) {
      const tone = step ? steps.includes(step.number) ? ' on' : ' off' : '';
      node.setAttribute('class', name + tone);
      if (name === 'figure-lane') node.setAttribute('marker-end', `url(#figure-head${tone.replace(' ', '-')})`);
    }
    const lit = step?.flow ? reach(step.flow) : null;   // the parts that work inside the chosen step
    for (const [name, box] of boxes) {
      if (deeper.has(name)) box.className = box.className.replace(/ (on|chosen)$/, '') + (lit?.has(name) && placed.parts.find(part => part.name === name).grey ? ' on' : state.part === name ? ' chosen' : '');
      else box.setAttribute('aria-pressed', String(state.part === name));
    }

    const held = copier && document.activeElement === copier;
    now.replaceChildren();
    copier = undefined;
    if (!step) now.append(prose('p', '', 'with these buttons or the arrow keys.', 'Follow the flow step by step'));
    else {
      const line = element('p');
      const place = numbers.every((number, index) => number === index + 1) ? `Step ${step.number} of ${numbers.length}` : `Step ${step.number}, ${numbers.indexOf(step.number) + 1} of ${numbers.length}`;
      line.append(element('b', '', `${place} `));
      if (step.type === 'transfer') line.append(element('span', 'flow-who', `${step.from} → ${step.to}${times(step)}`), ' ');
      line.append(prose('span', '', step.type === 'repeat' ? loopText(step) : step.text), ' ');
      const reference = `#${flow.name}.${step.number}`;
      copier = button('reference-button', reference, () => copy(reference));
      copier.id = 'figure-copy';
      copier.title = `Copy ${reference}`;
      line.append(copier);
      now.append(line);
      if (held) copier.focus();
      const inner = step.flow && model.flows.find(item => item.name === step.flow);
      if (inner && !trail.some(item => item.flow === step.flow)) {
        const link = element('a', '', step.flow);
        link.href = flowHash(childTrail(trail, step));
        const more = element('p', 'flow-inner', 'What happens inside: ');
        more.append(link, `, ${inner.steps.length} step${inner.steps.length === 1 ? '' : 's'}`);
        now.append(more);
      }
      for (const { text } of asks(step.number)) now.append(prose('p', 'figure-ask', text, 'For you'));
    }

    side.replaceChildren();
    const part = state.part && placed.parts.find(item => item.name === state.part);
    if (part) {
      const module = moduleOf(part.name);
      side.append(element('h3', '', part.name));
      if (host === part.name) side.append(prose('p', 'muted', `This picture is inside \`${part.name}\`: what it does at step ${above.step} of \`${above.flow}\`.`));
      if (!module) side.append(element('p', 'muted', 'This part is named in the flow and has no page in the design.'));
      else {
        const text = module.sections.find(section => section.title.toLowerCase() === 'responsibility')?.text;
        if (text) side.append(prose('p', '', text));
        const users = model.modules.filter(other => other.uses.some(use => use.name === part.name)).map(other => other.name);
        const lines = [['Uses', module.uses.map(use => use.name)], ['Used by', users]].filter(([, names]) => names.length);
        if (lines.length) side.append(element('p', 'muted', lines.map(([label, names]) => `${label} ${names.join(', ')}`).join(' · ')));
        for (const question of model.questions.filter(item => !item.checked && item.ownerType === 'module' && item.owner === part.name)) side.append(prose('p', 'figure-ask', question.text, 'For you'));
        const link = element('a', '', `Everything about ${part.name}`);
        link.href = `#module/${encodeURIComponent(part.name)}`;
        side.append(link);
      }
    } else if (blocks.some(block => block.title)) {
      side.append(element('h3', '', blocks.every(block => block.title) ? `In ${blocks.length} stages` : 'In order'));
      for (const block of blocks) {
        const first = block.steps[0];
        const line = element('p', step && !block.steps.includes(step) ? 'muted' : '');
        line.append(element('span', 'figure-range', range(block)), block.title ? prose('span', '', block.summary ?? '', `${block.title}.`) : prose('span', '', first.type === 'repeat' ? loopText(first) : first.text));
        side.append(line);
      }
    }
  }

  const row = element('div', 'figure-row');
  const main = element('div', 'figure-main');   // the steps stay under the picture when the side text moves below it
  const frame = element('div', 'figure-frame');
  frame.append(picture);
  const key = element('p', 'figure-key', [
    'A box is a part: click one to read what it does. An arrow is one step, with its number; an answer that comes back is a step of its own.',
    'Click a number, or type it, to go to that step.',
    placed.notes.length && 'A note on the left is what a person or an outside service sends or gets.',
    placed.loops.length && 'An arc over a part is a loop.',
    placed.parts.some(part => part.outside) && 'A dashed box is outside the system.',
    deeper.size && 'A part marked + has more inside: click it to go in.',
    placed.links.length && 'A part in a lighter box works inside the part it names, in the step whose number stands on the dotted line between them.',
    flow.steps.some(step => asks(step.number).length) && 'A coloured number has a question for you.',
  ].filter(Boolean).join(' '));
  main.append(frame, turns, key);
  row.append(main, side);
  container.append(row);
  update();

  let typed = '', typedAt = 0, waiting;
  const keys = event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)) return;
    if (event.key === 'ArrowRight') go(1);
    else if (event.key === 'ArrowLeft') go(-1);
    else if (/^[0-9]$/.test(event.key)) {   // a typed number goes to that step
      const now = Date.now();
      typed = now - typedAt < 900 ? typed + event.key : event.key;
      typedAt = now;
      if (!numbers.some(number => String(number).startsWith(typed))) typed = event.key;
      const jump = () => { const number = Number(typed); typed = ''; if (numbers.includes(number)) show(number); };
      clearTimeout(waiting);
      // 1 can be the start of 10: then wait a moment for the second digit.
      if (numbers.some(number => String(number).length > typed.length && String(number).startsWith(typed))) waiting = setTimeout(jump, 600);
      else jump();
    }
    else if (event.key === 'Escape') {   // first back to the whole picture, then out of the part this picture is inside
      if (state.part || state.step !== null) { state.part = null; show(null); }
      else if (trail.length > 1 && environment.location) environment.location.hash = flowHash(parentTrail(trail));
    }
  };
  environment.addEventListener?.('keydown', keys);
  return { destroy: () => { environment.removeEventListener?.('keydown', keys); clearTimeout(waiting); } };
}
