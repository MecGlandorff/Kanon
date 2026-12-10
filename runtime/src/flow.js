// Shared, data-only helpers for the viewer and its published navigation contract.
export function mainFlowNames(model) {
  const referenced = new Set(model.flows.flatMap(flow => flow.steps.flatMap(step => step.flow ? [step.flow] : [])));
  return model.flows.filter(flow => !referenced.has(flow.name)).map(flow => flow.name);
}

// The step IDs a text cites, such as #headline.4. The viewer places a question only where it cites.
export function citedSteps(text, model) {
  return model.flows.flatMap(flow => flow.steps.map(step => `${flow.name}.${step.number}`))
    .filter(id => text.split(`#${id}`).slice(1).some(rest => !/^\d/.test(rest)));
}

// The boxes of a flow: each authored block with its steps, and every other step on its own.
export function processBlocks(flow) {
  const blocks = [];
  const assigned = new Set();
  for (const step of flow.steps) {
    if (assigned.has(step.number)) continue;
    const group = (flow.blocks ?? []).find(item => item.steps.includes(step.number));
    const steps = group ? flow.steps.filter(item => group.steps.includes(item.number)) : [step];
    steps.forEach(item => assigned.add(item.number));
    blocks.push({ title: group?.title, summary: group?.summary, steps });
  }
  return blocks;
}

// A loop in the page's words. The prefix numbers the steps of a flow shown inside another.
export const loopText = (step, prefix = '') => `repeat ${step.fromStep < step.number - 1
  ? `steps ${prefix}${step.fromStep} to ${prefix}${step.number - 1}` : `step ${prefix}${step.fromStep}`} until ${step.text}`;

const tidy = text => text.split(/\s+/).filter(Boolean).join(' ');   // the page shows a run of spaces as one
// The share of the words of one text that another text also has.
const words = text => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
const share = (text, other) => {
  const mine = words(text), theirs = words(other);
  return [...mine].filter(word => theirs.has(word)).length / (mine.size || 1);
};

// Line up two lists of strings. Returns [earlier index, later index] pairs in reading order; one
// side is undefined where an entry went or came, and a third item is true where an entry moved.
// Equal entries are matched by their longest common subsequence, and of two that are as long the
// one that leaves more entries in place. Of the rest, an entry that went from one place and came
// in the same words at another has moved. Then, between two matches, an entry that went and one
// that came are one reworded entry when each has half the words of the other, best match first;
// the texts to compare for that are given apart. Nothing else is paired: an entry replaced by an
// unlike one went, and the other came.
function lineUp(earlier, later, earlierText, laterText) {
  const common = Array.from({ length: earlier.length + 1 }, () => new Array(later.length + 1).fill(0));
  for (let i = earlier.length - 1; i >= 0; i--) for (let j = later.length - 1; j >= 0; j--) {
    common[i][j] = earlier[i] === later[j] ? common[i + 1][j + 1] + (i === j ? 1001 : 1000) : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const gaps = [{ went: [], came: [] }];   // each match, with what went and what came after it
  for (let i = 0, j = 0; i < earlier.length || j < later.length;) {
    if (i < earlier.length && j < later.length && earlier[i] === later[j]) gaps.push({ match: [i++, j++], went: [], came: [] });
    else if (j < later.length && (i === earlier.length || common[i][j + 1] >= common[i + 1][j])) gaps.at(-1).came.push(j++);
    else gaps.at(-1).went.push(i++);
  }
  const mate = new Map();   // later index → earlier index
  const moved = new Set();
  const free = i => ![...mate.values()].includes(i);
  for (const j of gaps.flatMap(gap => gap.came)) {
    const from = gaps.flatMap(gap => gap.went).find(i => free(i) && earlier[i] === later[j]);
    if (from !== undefined) { mate.set(j, from); moved.add(j); }
  }
  const pairs = [];
  for (const { match, went, came } of gaps) {
    if (match) pairs.push(match);
    const alike = went.filter(free).flatMap(i => came.filter(j => !mate.has(j)).map(j => [Math.min(share(earlierText[i], laterText[j]), share(laterText[j], earlierText[i])), i, j]))
      .filter(([shared]) => shared >= 0.5).sort((a, b) => b[0] - a[0]);
    for (const [, i, j] of alike) if (free(i) && !mate.has(j)) mate.set(j, i);
    const rest = went.filter(free);
    for (const j of came) {
      if (moved.has(j)) { pairs.push([mate.get(j), j, true]); continue; }
      while (rest[0] < mate.get(j)) pairs.push([rest.shift(), undefined]);
      pairs.push([mate.get(j), j]);
    }
    pairs.push(...rest.map(i => [i, undefined]));
  }
  return pairs;
}

// What differs between the design as the engineer last saw it and the design now, in what the
// flow figure says: its steps, stage headings and questions. Which stage a step is in is not
// compared, and a flow that was removed is not reported. Steps and headings are matched by what
// they say, not by number, so adding one step marks one step. A removed step, heading or question
// stays on the list until the engineer marks the design as seen.
// Each difference has a kind; places, the step IDs where it is drawn (flow.0 is the top of a
// flow; above means over that step, not under it); the earlier wording when there was one, as was,
// or as moved (the step number it had) or loop (the loop it was); stage, for a step removed with
// its whole stage; text, for a question; renumbers, when the step after it got a new number; and
// an id that stays the same while the difference does.
export function differences(seen, model) {
  const found = [];
  const renumbered = new Map();   // earlier step ID → step ID now, for every step still there
  const wording = step => `${step.from} → ${step.to}${step.fanOut ? ` ×${step.fanOut}` : ''}: ${step.text}${step.flow ? ` (flow: ${step.flow})` : ''}`;
  const said = flow => flow.steps.map(step => tidy(step.type === 'repeat' ? `repeat until ${step.text}` : wording(step)));
  // What two steps are alike in: who takes part and what is said, not the fan-out or the flow a step opens.
  const texts = flow => flow.steps.map(step => step.type === 'repeat' ? `repeat until ${step.text}` : `${step.from} → ${step.to}: ${step.text}`);
  // The earlier wording to show: a loop, which the page words itself, or a step in full unless only its text changed.
  const shown = (step, now) => step.type === 'repeat' ? { loop: { fromStep: step.fromStep, number: step.number, text: step.text } }
    : { was: now && ['from', 'to', 'fanOut', 'flow'].every(field => step[field] === now[field]) ? step.text : wording(step) };
  const heading = block => `${tidy(block.title)}\n${tidy(block.summary ?? '')}`;
  const drawn = flow => (flow.blocks ?? []).filter(block => block.steps.length);   // a heading without steps is not drawn
  for (const flow of model.flows) {
    const earlier = seen.flows.find(item => item.name === flow.name);
    if (!earlier) { found.push({ kind: 'flow', places: [`${flow.name}.0`], id: `flow:${flow.name}` }); continue; }
    const earlierBlocks = drawn(earlier), blocks = drawn(flow);
    const before = said(earlier), after = said(flow);
    const pairs = lineUp(before, after, texts(earlier), texts(flow));
    const kept = pairs.filter(pair => !pair.includes(undefined)).map(([i, j]) => [earlier.steps[i].number, flow.steps[j].number]);
    for (const [was, now] of kept) renumbered.set(`${flow.name}.${was}`, `${flow.name}.${now}`);
    // Stage headings. The same words are the same heading, wherever it stands now. Of the rest, a
    // heading with the title of an earlier one, or else over the step that an earlier one led, is
    // that heading reworded, and any other is new. An earlier heading that nothing accounts for
    // went: it is drawn over the first of its steps that is still there, and when none is, its
    // removed steps name it.
    const named = block => [block.title, block.summary].filter(Boolean).join('. ');
    const fresh = [...blocks], lost = new Set();
    const pick = match => { const index = fresh.findIndex(match); return index < 0 ? undefined : fresh.splice(index, 1)[0]; };
    const changed = earlierBlocks.filter(block => !pick(other => heading(other) === heading(block)))
      .map(was => [was, pick(block => tidy(block.title) === tidy(was.title))]);
    for (const [was, titled] of changed) {
      const place = was.steps.map(number => renumbered.get(`${flow.name}.${number}`)).find(Boolean);
      const now = titled ?? (place && pick(block => `${flow.name}.${block.steps[0]}` === place));
      if (now) found.push({ kind: 'stage', places: [`${flow.name}.${now.steps[0]}`], id: `stage:${flow.name}:was ${heading(was)}`, was: titled ? was.summary || 'no summary' : named(was) });
      else if (place) found.push({ kind: 'stage-gone', places: [place], above: true, was: `stage ${named(was)}`, id: `stage-gone:${flow.name}:${heading(was)}` });
      else lost.add(was);
    }
    for (const block of fresh) found.push({ kind: 'stage', places: [`${flow.name}.${block.steps[0]}`], id: `stage:${flow.name}:${heading(block)}` });
    const stage = step => step && earlierBlocks.find(block => block.steps.includes(step.number));   // the stage a step was in
    const start = loop => kept.find(([was]) => was === loop.fromStep)?.[1];   // where a loop started, as a step number now
    let last = 0, lastWas;   // the latest step still there, and what it was
    pairs.forEach((pair, index) => {
      const was = earlier.steps[pair[0]], now = flow.steps[pair[1]];
      const later = pairs.slice(index + 1);
      const next = later.find(([i, j, moved]) => !moved && i !== undefined && j !== undefined);   // the step that follows, then and now
      const renumbers = Boolean(next) && earlier.steps[next[0]].number !== flow.steps[next[1]].number;
      if (!now) {
        // A removed step is drawn under the step before it when the two shared a stage, otherwise
        // over the step after it when those two did.
        const following = later.find(other => other[1] !== undefined);
        const above = stage(was) !== stage(lastWas) && following?.[0] !== undefined && stage(was) === stage(earlier.steps[following[0]]);
        found.push({ kind: 'gone', places: [`${flow.name}.${above ? flow.steps[following[1]].number : last}`], above, renumbers, id: `was:${flow.name}:${before[pair[0]]}`,
          ...shown(was), ...(lost.has(stage(was)) && { stage: stage(was).title }) });
        return;
      }
      last = now.number; lastWas = was;
      // A loop is the same loop when it returns to the same step, whatever that step's number is now, or reads as it did.
      const same = !pair[2] && before[pair[0]] === after[pair[1]] && (now.type !== 'repeat' || start(was) === now.fromStep || loopText(was) === loopText(now));
      if (!same) found.push({ kind: 'step', places: [`${flow.name}.${last}`], renumbers: !was && renumbers, id: was ? `was:${flow.name}:${before[pair[0]]}` : `step:${flow.name}:${after[pair[1]]}`,
        ...(was && (pair[2] && was.type !== 'repeat' ? { moved: was.number } : shown(was, now))) });
    });
  }
  // Questions are matched one to one. A question is the same question when it says the same and is
  // still open or still answered, also when the step IDs it cites were renumbered with their steps.
  // Any other question now is new, or an answer. It takes the place of the open question most like
  // it that has four in five of its words in it, and an open question that nothing replaces was removed.
  const carried = text => model.flows.reduce((result, { name }) => result.split(`#${name}.`).map((part, index) => index
    ? part.replace(/^\d+/, number => renumbered.get(`${name}.${number}`)?.slice(name.length + 1) ?? number) : part).join(`#${name}.`), text);
  const rest = [...seen.questions];
  const take = match => { const index = rest.findIndex(match); return index >= 0 && rest.splice(index, 1); };
  const unmatched = read => question => !take(earlier => earlier.checked === question.checked && read(earlier.text) === question.text);
  for (const question of model.questions.filter(unmatched(carried)).filter(unmatched(text => text))) {
    const close = rest.filter(earlier => !earlier.checked && share(carried(earlier.text), question.text) >= 0.8)
      .sort((a, b) => share(question.text, b.text) - share(question.text, a.text))[0];
    if (close) rest.splice(rest.indexOf(close), 1);
    const kind = question.checked ? 'answered' : 'asked';
    found.push({ kind, text: question.text, places: citedSteps(question.text, model), id: `${kind}:${question.text}` });
  }
  for (const { text } of rest.filter(question => !question.checked)) found.push({ kind: 'dropped', text, id: `dropped:${text}`,
    places: citedSteps(text, seen).flatMap(place => renumbered.get(place) ?? []) });
  return found;
}

export function flowHash(trail) {
  return '#flow/' + trail.flatMap(item => item.step == null ? [item.flow] : [item.flow, String(item.step)]).map(encodeURIComponent).join('/');
}

export function flowTrail(hash, model) {
  const source = hash.replace(/^#/, '');
  if (!source.startsWith('flow/')) throw new Error('Expected a flow address.');
  let parts;
  try { parts = source.slice(5).split('/').map(decodeURIComponent); }
  catch { throw new Error('Invalid encoding in the flow address.'); }
  if (parts.length % 2 !== 1) throw new Error('Incomplete flow address.');
  const flows = new Map(model.flows.map(flow => [flow.name, flow]));
  const seen = new Set();
  const trail = [];
  for (let index = 0; index < parts.length; index += 2) {
    const flow = flows.get(parts[index]);
    if (!flow) throw new Error(`Unknown flow "${parts[index]}".`);
    if (seen.has(flow.name)) throw new Error('A flow cannot contain itself.');
    seen.add(flow.name);
    const step = parts[index + 1] === undefined ? null : Number(parts[index + 1]);
    if (step !== null && (!/^[1-9]\d*$/.test(parts[index + 1]) || !Number.isSafeInteger(step) ||
        !flow.steps.some(item => item.number === step && item.flow === parts[index + 2]))) {
      throw new Error(`Step ${parts[index + 1]} does not open "${parts[index + 2]}".`);
    }
    trail.push({ flow: flow.name, step });
  }
  return trail;
}

export function parentTrail(trail, index = trail.length - 2) {
  if (index < 0 || index >= trail.length) return [];
  return trail.slice(0, index + 1).map((item, position) => ({ flow: item.flow, step: position === index ? null : item.step }));
}

export function childTrail(trail, step) {
  return [...trail.slice(0, -1), { flow: trail.at(-1).flow, step: step.number }, { flow: step.flow, step: null }];
}

// Where the inside of a part is drawn: the nearest flow that a step handed to this part opens.
// For a part that is not in this flow itself, it is the nearest flow the part works in. Looked
// for through the flows that this flow's steps open, each flow once, then from the other main
// flows. A step handed to a person is opened by the part that hands it over.
export function insideTrail(model, trail, part) {
  const flows = new Map(model.flows.map(flow => [flow.name, flow]));
  const human = name => model.modules?.find(module => module.name === name)?.kind === 'human';
  const takes = (flow, name) => (flow?.steps ?? []).some(step => step.from === name || step.to === name);
  const guest = !takes(flows.get(trail.at(-1).flow), part);
  const here = new Set(trail.map(item => item.flow));
  const search = start => {
    const paths = [start], seen = new Set();
    for (const path of paths) {
      for (const step of flows.get(path.at(-1).flow)?.steps ?? []) {
        const inner = flows.get(step.flow);
        if (!inner || here.has(inner.name) || path.some(item => item.flow === inner.name)) continue;
        const next = childTrail(path, step);
        if (guest ? takes(inner, part) : (human(step.to) ? step.from : step.to) === part) return next;
        if (!seen.has(inner.name)) { seen.add(inner.name); paths.push(next); }
      }
    }
    return null;
  };
  return search(trail) ?? (guest ? null : mainFlowNames(model).filter(name => !here.has(name)).map(name => search([{ flow: name, step: null }])).find(Boolean) ?? null);
}
