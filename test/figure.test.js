import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseDesign } from '../runtime/src/parse.js';
import { placeFlow } from '../runtime/src/figure.js';

const step = (number, from, to, more = {}) => ({ number, type: 'transfer', from, to, text: `step ${number}`, ...more });
const repeat = (number, fromStep, text = 'done') => ({ number, type: 'repeat', fromStep, text });
const design = (kinds, ...flows) => ({ modules: Object.entries(kinds).map(([name, kind]) => ({ name, kind })), flows: flows.map(([name, ...steps]) => ({ name, steps })) });
const part = (placed, name) => placed.parts.find(item => item.name === name);
const lane = (placed, number) => placed.lanes.find(item => item.step === number);
const draw = (kinds, ...flows) => { const model = design(kinds, ...flows); return placeFlow(model, model.flows[0]); };
// What a reader would trip over in a placed flow.
function faults(placed, flow) {
  const found = [], say = (what, detail = '') => found.push(`${what} ${detail}`.trim());
  const marked = new Set([...placed.lanes.map(item => item.step), ...placed.loops.flatMap(loop => loop.steps), ...placed.notes.map(note => note.step)]);
  for (const item of flow.steps) if (!marked.has(item.number)) say('step not in the picture', item.number);
  const segments = placed.lanes.flatMap(item => item.points.slice(1).map((end, index) => ({ step: item.step, start: item.points[index], end })));
  for (const { step: number, start, end } of segments) {
    const { from, to } = flow.steps.find(item => item.number === number);
    if (start[0] !== end[0] && start[1] !== end[1]) say('slanted arrow', number);
    for (const box of placed.parts) if (box.name !== from && box.name !== to && Math.max(start[0], end[0]) > box.x && Math.min(start[0], end[0]) < box.x + box.w
      && Math.max(start[1], end[1]) > box.y && Math.min(start[1], end[1]) < box.y + box.h) say('arrow through a part', `${number} ${box.name}`);
  }
  placed.parts.forEach((a, index) => placed.parts.slice(index + 1).forEach(b => { if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) say('parts overlap', `${a.name} ${b.name}`); }));
  const heights = placed.notes.map(note => note.y).sort((a, b) => a - b);
  if (heights.some((y, index) => index && y - heights[index - 1] < 84)) say('notes overlap');
  const same = list => list.length - new Set(list.map(item => JSON.stringify(item))).size;
  if (same([...placed.lanes, ...placed.links].map(item => item.at.map(Math.round)))) say('two numbers in one place');
  // Every part that works inside another is joined to it by one line, which runs through no part.
  for (const box of placed.parts.filter(item => item.grey)) if (placed.links.filter(link => link.part === box.name && link.inside === box.inside && flow.steps.some(item => item.number === link.step && item.flow)).length !== 1) say('inner part not joined', box.name);
  const joins = placed.links.flatMap(link => link.points.slice(1).map((end, index) => ({ step: `inside ${link.part}`, link, start: link.points[index], end })));
  for (const { link, start, end } of joins) {
    if (start[0] !== end[0] && start[1] !== end[1]) say('slanted line', link.part);
    for (const box of placed.parts) if (box.name !== link.part && box.name !== link.inside && Math.max(start[0], end[0]) > box.x && Math.min(start[0], end[0]) < box.x + box.w
      && Math.max(start[1], end[1]) > box.y && Math.min(start[1], end[1]) < box.y + box.h) say('line through a part', `${link.part} ${box.name}`);
  }
  // Two arrows may cross; they may not run along each other.
  const along = (a, b, axis) => a.start[axis] === a.end[axis] && b.start[axis] === b.end[axis] && Math.abs(a.start[axis] - b.start[axis]) < 1
    && Math.min(Math.max(a.start[1 - axis], a.end[1 - axis]), Math.max(b.start[1 - axis], b.end[1 - axis])) - Math.max(Math.min(a.start[1 - axis], a.end[1 - axis]), Math.min(b.start[1 - axis], b.end[1 - axis])) > 1;
  segments.push(...joins);
  segments.forEach((a, index) => segments.slice(index + 1).forEach(b => { if (a.step !== b.step && (along(a, b, 0) || along(a, b, 1))) say('two arrows on one line', `${a.step} ${b.step}`); }));
  const all = [...placed.parts.flatMap(box => [[box.x, box.y], [box.x + box.w, box.y + box.h]]), ...[...placed.lanes, ...placed.links].flatMap(item => [...item.points, item.at]), ...heights.map(y => [0, y])];
  if (all.some(([x, y]) => !(x >= 0 && x <= placed.width && y >= 0 && y <= placed.height))) say('outside the picture');
  return found;
}

test('a part stands right of the part that first hands it something, and a request and its answer are two straight arrows', () => {
  const placed = draw({}, ['ask', step(1, 'shell', 'search'), step(2, 'search', 'scorer'), step(3, 'search', 'board'), step(4, 'search', 'shell')]);
  assert.ok(part(placed, 'shell').x < part(placed, 'search').x && part(placed, 'search').x < part(placed, 'scorer').x);
  assert.equal(part(placed, 'scorer').x, part(placed, 'board').x);
  assert.ok(part(placed, 'scorer').y < part(placed, 'board').y);
  const [there, back] = [lane(placed, 1), lane(placed, 4)].map(item => item.points);
  assert.deepEqual([there.length, back.length], [2, 2]);
  assert.equal(there[0][1], there[1][1]);
  assert.equal(back[0][1], back[1][1]);
  assert.notEqual(there[0][1], back[0][1]);
  assert.ok(there[0][0] < there[1][0] && back[0][0] > back[1][0]);
});

test('an arrow that cannot run straight turns through the gaps between the columns and never through a part', () => {
  const row = ['row', step(1, 'first', 'second'), step(2, 'second', 'third'), step(3, 'third', 'first')];
  let placed = draw({}, row);
  assert.equal(lane(placed, 3).points.length, 6);   // down a gap, along under every part, up a gap
  assert.ok(lane(placed, 3).points[2][1] > Math.max(...placed.parts.map(box => box.y + box.h)));
  assert.deepEqual(faults(placed, design({}, row).flows[0]), []);

  const column = ['column', step(1, 'hub', 'reader'), step(2, 'hub', 'worker'), step(3, 'reader', 'worker')];
  placed = draw({}, column);
  assert.equal(lane(placed, 3).points.length, 2);   // one above the other: straight down
  placed = draw({}, [...column, step(4, 'worker', 'worker')]);
  assert.equal(lane(placed, 3).points.length, 4);   // the words over the loop are in the way: round the side
  assert.ok(lane(placed, 3).points[1][0] > part(placed, 'worker').x + part(placed, 'worker').w);

  const corner = ['corner', step(1, 'a', 'b'), step(2, 'b', 'c'), step(3, 'a', 'd'), step(4, 'd', 'c'), step(5, 'c', 'd', { fanOut: 3 })];
  placed = draw({}, corner);
  const [up, down] = [lane(placed, 4), lane(placed, 5)];
  assert.deepEqual([up.points.length, down.points.length, down.fanOut], [4, 4, 3]);
  for (const item of [up, down]) assert.ok(item.points[1][0] > part(placed, 'd').x + part(placed, 'd').w && item.points[1][0] < part(placed, 'c').x);
  assert.notEqual(up.points[1][0], down.points[1][0]);
  assert.deepEqual(faults(placed, design({}, corner).flows[0]), []);

  // The part that answers a person stands above another part, and three parts stand in one column.
  for (const [kinds, flow] of [
    [{ engineer: 'human' }, ['answer', step(1, 'engineer', 'skill'), step(2, 'skill', 'runtime'), step(3, 'skill', 'viewer'), step(4, 'runtime', 'engineer')]],
    [{}, ['three', step(1, 'skill', 'store'), step(2, 'skill', 'runtime'), step(3, 'skill', 'agent'), step(4, 'store', 'agent')]],
  ]) assert.deepEqual(faults(draw(kinds, flow), design(kinds, flow).flows[0]), []);
});

test('people stand outside as notes, every step has its place, a loop has room over its part, and parts of inner flows are grey', () => {
  const kinds = { engineer: 'human', reviewer: 'human', auditor: 'human', store: 'external' };
  const flows = [
    ['run', step(1, 'engineer', 'runner', { fanOut: 8 }), step(2, 'runner', 'worker', { flow: 'inner' }), step(3, 'worker', 'worker', { fanOut: 4 }), repeat(4, 3, 'every seed is done'), step(5, 'worker', 'store'),
      step(6, 'store', 'engineer'), step(7, 'runner', 'engineer'), step(8, 'engineer', 'reviewer'), repeat(9, 8, 'both agree'), repeat(10, 9), step(11, 'runner', 'keeper', { flow: 'keep' })],
    ['inner', step(1, 'worker', 'helper'), step(2, 'helper', 'auditor'), step(3, 'helper', 'helper', { flow: 'keep' })],
    ['keep', step(1, 'keeper', 'disk', { flow: 'inner' })],
  ];
  const model = design(kinds, ...flows), placed = placeFlow(model, model.flows[0]);
  assert.deepEqual(placed.parts.filter(box => !box.grey).map(box => box.name), ['runner', 'worker', 'store', 'keeper']);
  assert.deepEqual(placed.notes.map(note => [note.step, note.label]), [[1, 'engineer sends'], [7, 'engineer gets'], [6, 'engineer gets'], [8, 'engineer → reviewer']]);
  assert.equal(lane(placed, 1).fanOut, 8);
  assert.deepEqual(placed.loops.map(loop => [loop.part, loop.steps, loop.text, loop.fanOut]),
    [['worker', [3, 4], 'until every seed is done', 4], ['runner', [9], 'repeat step 8 until both agree', undefined], ['runner', [10], 'repeat step 9 until done', undefined]]);
  assert.ok(part(placed, 'runner').y >= 26 + 2 * 52);   // room for the words over two loops
  assert.equal(part(placed, 'store').outside, true);
  const [helper, disk] = [part(placed, 'helper'), part(placed, 'disk')];   // both under worker's column: one opened by worker, one by keeper
  assert.ok(helper.grey && disk.grey && helper.x === part(placed, 'worker').x && disk.x === helper.x && disk.y >= helper.y + helper.h);
  assert.ok(helper.y > Math.max(...placed.parts.filter(box => !box.grey).map(box => box.y + box.h)));
  assert.equal(part(placed, 'auditor'), undefined);
  const [first, second] = placed.notes.map(note => note.y), runner = part(placed, 'runner');
  assert.ok(second - first >= 84 && first > runner.y && second < runner.y + runner.h);   // two notes fit beside the part they belong to
  assert.deepEqual(faults(placed, model.flows[0]), []);
  assert.equal(placeFlow(model, { name: 'empty', steps: [] }), null);
  assert.equal(placeFlow(model, { name: 'talk', steps: [step(1, 'engineer', 'reviewer')] }), null);
  const talk = { name: 'talk', steps: [step(1, 'engineer', 'reviewer'), step(2, 'reviewer', 'runner'), step(3, 'engineer', 'reviewer'), repeat(4, 3)] };
  assert.deepEqual(placeFlow(model, talk).loops.map(loop => loop.part), ['runner']);   // a loop among people stands over the first part there is
});

test('three thousand random flows and the flows of this repository are placed without a fault', () => {
  let seed = 20261209;
  const random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const pick = list => list[Math.floor(random() * list.length)];
  for (let run = 0; run < 3000; run++) {
    const names = [...'abcdefghij'].slice(0, 2 + Math.floor(random() * 8));
    const kinds = Object.fromEntries(names.map(name => [name, pick(['service', 'service', 'service', 'library', 'store', 'human', 'external'])]));
    const make = (name, inner) => [name, ...Array.from({ length: 1 + Math.floor(random() * 12) }, (_, index) => index && random() < 0.12
      ? repeat(index + 1, 1 + Math.floor(random() * index))
      : step(index + 1, pick(names), pick([...names, 'unnamed']), { ...(random() < 0.15 ? { fanOut: 3 } : {}), ...(random() < 0.15 ? { flow: pick(inner) } : {}) }))];
    const model = design(kinds, make('main', ['one', 'two', 'missing']), make('one', ['two', 'main']), make('two', ['one']));
    const placed = placeFlow(model, model.flows[0]);
    if (placed) assert.deepEqual(faults(placed, model.flows[0]), [], JSON.stringify({ kinds, steps: model.flows[0].steps }));
  }
  const own = parseDesign(fileURLToPath(new URL('../design', import.meta.url)));
  assert.ok(own.flows.length);
  for (const flow of own.flows) assert.deepEqual(faults(placeFlow(own, flow), flow), [], flow.name);
});
