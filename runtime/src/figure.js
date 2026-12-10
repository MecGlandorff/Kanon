import { loopText } from './flow.js';

// Place one flow as a picture of its parts: where each part stands and how each step runs between
// them. Only the authored steps and the kinds of the parts are used; the viewer draws the result.
// Parts stand in columns with a free gap between them. An arrow is straight between two parts that
// face each other, and otherwise turns through those gaps, so no arrow runs through a part.
const WIDTH = 150, HEIGHT = 84, ACROSS = 64, DOWN = 36;   // a part, and the gaps beside and under it
const NOTE = 216, APART = 84, LANE = 28, LOOP = 52;       // a note and the distance to the next; between two arrows; the words over a loop

export function placeFlow(model, flow) {
  const kind = name => model.modules?.find(module => module.name === name)?.kind;
  const transfers = flow.steps.filter(step => step.type === 'transfer');
  // A person stands outside on the left, and so does an outside service that starts the flow.
  const outside = new Set(transfers.flatMap(step => [step.from, step.to]).filter(name => kind(name) === 'human'));
  if (kind(transfers[0]?.from) === 'external') outside.add(transfers[0].from);
  const within = step => [step.from, step.to].find(name => !outside.has(name));
  const push = (map, key, ...values) => (map.get(key) ?? map.set(key, []).get(key)).push(...values);

  // A part hangs under the part that first sent it something: a column for each hand-over, and a
  // row for each part that is sent nothing further.
  const seen = new Set(outside), parent = new Map(), order = [];
  for (const step of transfers) for (const [name, from] of [[step.from, null], [step.to, step.from]]) {
    if (seen.has(name)) continue;
    seen.add(name); order.push(name); parent.set(name, from && !outside.has(from) ? from : null);
  }
  if (!order.length) return null;   // only people: nothing to draw
  const span = new Map(), column = new Map();
  let rows = 0;
  const place = (name, depth) => {
    const first = rows, below = order.filter(other => parent.get(other) === name);
    column.set(name, depth);
    if (below.length) below.forEach(other => place(other, depth + 1)); else rows++;
    span.set(name, [first, rows - 1]);
  };
  order.filter(name => !parent.get(name)).forEach(name => place(name, 0));

  // A loop is an arc over one part: a step the part sends itself, or a "repeat from", which stands
  // over the first part that takes a step inside it.
  const loops = [], taken = new Set();
  for (const step of flow.steps) {
    if (step.type === 'transfer' && step.from === step.to && !outside.has(step.from)) {
      const until = flow.steps.find(other => other.type === 'repeat' && other.fromStep === step.number && other.number === step.number + 1);
      if (until) taken.add(until.number);
      loops.push({ part: step.from, steps: until ? [step.number, until.number] : [step.number], text: until ? `until ${until.text}` : step.text, fanOut: step.fanOut });
    } else if (step.type === 'repeat' && !taken.has(step.number)) {
      loops.push({ part: within(transfers.find(other => other.number >= step.fromStep && within(other)) ?? transfers.find(within)), steps: [step.number], text: loopText(step) });
    }
  }
  loops.forEach(loop => { loop.turn = loops.filter(other => other.part === loop.part).indexOf(loop); });

  // What runs between two parts, what comes from or goes outside, and what passes among people only.
  const between = new Map(), near = new Map(), far = [];
  for (const step of transfers) {
    const part = within(step);
    if (outside.has(step.from) || outside.has(step.to)) { if (part && !column.get(part)) push(near, part, step); else far.push(step); }
    else if (step.from !== step.to) push(between, [step.from, step.to].sort().join(' '), step);
  }

  // A row gets room above it for the loops of its parts, and is as tall as the notes and arrows beside its parts need.
  const left = outside.size ? NOTE + 36 : 2, room = Array(rows).fill(0), tall = Array(rows).fill(HEIGHT), tops = [];
  for (const loop of loops) { const row = span.get(loop.part)[0]; room[row] = Math.max(room[row], 26 + LOOP * (loop.turn + 1)); }
  const grow = (first, last, height) => { tall[last] = Math.max(tall[last], height - (last - first) * (HEIGHT + DOWN)); };
  for (const [name, steps] of near) grow(...span.get(name), steps.length * APART);
  for (const steps of between.values()) {
    const [a, b] = [steps[0].from, steps[0].to].map(name => span.get(name)), first = Math.max(a[0], b[0]), last = Math.min(a[1], b[1]);
    if (first <= last) grow(first, last, steps.length * LANE + 16);
  }
  room.forEach((extra, row) => tops.push((row ? tops[row - 1] + tall[row - 1] + DOWN : 4) + extra));
  const parts = new Map(order.map(name => { const [first, last] = span.get(name);
    return [name, { name, x: left + column.get(name) * (WIDTH + ACROSS), y: tops[first], w: WIDTH, h: tops[last] + tall[last] - tops[first], outside: kind(name) === 'external' }]; }));

  const lanes = [], notes = [], bends = [], turning = [], used = new Map(), rails = new Map();
  let floor = tops[rows - 1] + tall[rows - 1] + 6;   // the lowest thing placed so far
  const lane = (step, points, at) => lanes.push({ step: step.number, fanOut: step.fanOut, points, at });
  const spread = (count, middle, space) => Array.from({ length: count }, (_, index) => middle + (index - (count - 1) / 2) * Math.min(LANE, space / count));
  // Whether a straight line misses every other part, and the words over its loops.
  const over = box => { const count = loops.filter(loop => loop.part === box.name).length; return count && 26 + LOOP * count; };
  const clear = (step, [[x1, y1], [x2, y2]]) => ![...parts.values()].some(box => box.name !== step.from && box.name !== step.to
    && Math.max(x1, x2) > box.x && Math.min(x1, x2) < box.x + box.w && Math.max(y1, y2) > box.y - over(box) && Math.min(y1, y2) < box.y + box.h);
  // A place in the gap left of a column, and a height at which an arrow crosses from the side of a
  // part into that gap, near the top or the bottom of the part. Every arrow that turns gets its own:
  // the places are spread once all are known, and a height keeps clear of what already crosses the gap.
  const take = key => { const count = used.get(key) ?? 0; used.set(key, count + 1); return count; };
  const gap = index => { const mine = take(index); return () => left + index * (WIDTH + ACROSS) - ACROSS * (1 - (mine + 1) / (used.get(index) + 1)); };
  const side = (box, low, index) => {
    const crossing = rails.get(index) ?? rails.set(index, []).get(index);
    const free = y => Math.min(...crossing.map(other => Math.abs(other - y)));   // how far from the nearest
    const heights = Array.from({ length: Math.max(1, Math.floor((box.h - 18) / 6)) }, (_, turn) => low ? box.y + box.h - 12 - 6 * turn : box.y + 12 + 6 * turn);
    const y = heights.find(height => free(height) >= 10) ?? heights.reduce((best, height) => free(height) > free(best) ? height : best);
    crossing.push(y);
    return y;
  };
  const bend = step => {
    const from = parts.get(step.from), to = parts.get(step.to), a = column.get(step.from), b = column.get(step.to), down = to.y > from.y;
    const x1 = a > b ? from.x : from.x + from.w, x2 = a < b ? to.x : to.x + to.w;
    if (Math.abs(a - b) <= 1) {   // in one column or in neighbouring ones: through the gap beside them
      const index = a === b ? a + 1 : Math.max(a, b), x = gap(index), y1 = side(from, down, index), y2 = side(to, !down, index);
      const middle = left + index * (WIDTH + ACROSS) - ACROSS / 2;   // where the numbers of straight arrows stand: the number of a turning one keeps to its own side
      turning.push(() => lane(step, [[x1, y1], [x(), y1], [x(), y2], [x2, y2]], [x() + (x() < middle ? -11 : 11), (y1 + y2) / 2 + 4]));
    } else {                      // further apart: down a gap, along under every part, and up a gap
      const first = a < b ? a + 1 : a, last = a < b ? b : b + 1, xa = gap(first), xb = gap(last), y1 = side(from, true, first), y2 = side(to, true, last), y = floor += 16;
      turning.push(() => lane(step, [[x1, y1], [xa(), y1], [xa(), y], [xb(), y], [xb(), y2], [x2, y2]], [(xa() + xb()) / 2, y - 6]));
    }
  };
  for (const steps of between.values()) {
    const [a, b] = [steps[0].from, steps[0].to].map(name => parts.get(name)).sort((one, two) => one.x - two.x || one.y - two.y);
    const top = Math.max(a.y, b.y), low = Math.min(a.y + a.h, b.y + b.h);
    const straight = a.x !== b.x && low - top >= 20
      ? spread(steps.length, (top + low) / 2, low - top - 16).map((y, index) => ({ points: [[a.x + a.w, y], [b.x, y]], at: [(a.x + a.w + b.x) / 2, index < steps.length / 2 ? y - 6 : y + 15] }))
      : a.x === b.x && !loops.some(loop => loop.part === b.name)   // the words over a loop leave no way in from above
        ? spread(steps.length, a.x + a.w / 2, a.w - 16).map(x => ({ points: [[x, a.y + a.h], [x, b.y]], at: [x + 12, (a.y + a.h + b.y) / 2 + 4] }))
        : [];
    if (!straight.length || !straight.every(item => clear(steps[0], item.points))) { bends.push(...steps); continue; }
    steps.forEach((step, index) => lane(step, step.from === a.name ? straight[index].points : [...straight[index].points].reverse(), straight[index].at));
    if (a.x !== b.x) for (let index = column.get(a.name) + 1; index <= column.get(b.name); index++) push(rails, index, ...straight.map(item => item.points[0][1]));
  }
  const note = (step, y) => notes.push({ step: step.number, text: step.text, y,
    label: !within(step) ? [...new Set([step.from, step.to])].join(' → ') : outside.has(step.from) ? `${step.from} sends` : `${step.to} gets` });
  for (const [name, steps] of near) {
    const box = parts.get(name);
    steps.forEach((step, index) => { const y = box.y + box.h / 2 + (index - (steps.length - 1) / 2) * APART;
      note(step, y); floor = Math.max(floor, y + 40);
      lane(step, outside.has(step.from) ? [[NOTE, y], [box.x, y]] : [[box.x, y], [NOTE, y]], [(NOTE + box.x) / 2, y - 6]); });
  }
  bends.forEach(bend);
  for (const step of far) {   // under everything: a part further in is reached through the gap left of it
    const y = floor + APART / 2 + 4;
    note(step, y); floor = y + APART / 2 - 4;
    if (!within(step)) continue;
    const box = parts.get(within(step)), index = column.get(box.name), x = gap(index), height = side(box, true, index), sends = outside.has(step.from);
    turning.push(() => { const points = [[NOTE, y], [x(), y], [x(), height], [box.x, height]]; lane(step, sends ? points : points.reverse(), [(NOTE + x()) / 2, y - 6]); });
  }
  // A part that only works inside a flow that a step opens stands under everything else, in the
  // column of the part that opens that flow. A line with the number of that step joins the two:
  // straight down when nothing stands between them, else through the gap right of their column.
  // People are never drawn as parts.
  const owner = (step, other) => [step.to, step.from, other].find(name => parts.has(name));
  const stack = new Map(), opened = transfers.filter(step => step.flow).map(step => [step.flow, owner(step, order[0]), step.number]), visited = new Set();
  for (const [name, opener, number] of opened) {
    if (visited.has(name)) continue;
    visited.add(name);
    for (const step of model.flows.find(other => other.name === name)?.steps ?? []) {
      if (step.type !== 'transfer') continue;
      for (const part of [step.from, step.to]) if (!seen.has(part) && kind(part) !== 'human') { seen.add(part); push(stack, parts.get(opener).x, { name: part, inside: opener, step: number }); }
      if (step.flow) opened.push([step.flow, owner(step, opener), number]);
    }
  }
  const grey = [...stack].flatMap(([x, inner]) => inner.map((part, index) => ({ ...part, x, y: floor + 26 + index * 62, w: WIDTH, h: 52, grey: true })));
  const links = [];
  for (const box of grey) {
    const host = parts.get(box.inside), x = host.x + WIDTH / 2, index = column.get(box.inside), under = host.y + host.h;
    const link = (points, at) => links.push({ part: box.name, inside: box.inside, step: box.step, points, at });
    const between = [...parts.values(), ...grey].some(other => other !== host && other !== box && other.x === host.x && other.y + other.h > under && other.y < box.y);
    if (!between) link([[x, under], [x, box.y]], [x + 10, box.y - 8]);
    else {
      const way = gap(index + 1), height = side(host, true, index + 1), y = box.y + box.h / 2;
      turning.push(() => link([[host.x + host.w, height], [way(), height], [way(), y], [box.x + box.w, y]], [way() + 9, y - 6]));
    }
  }
  turning.forEach(draw => draw());

  const boxes = [...parts.values(), ...grey];
  return { width: Math.max(...boxes.map(box => box.x + box.w), ...[...lanes, ...links].flatMap(item => item.points.map(point => point[0] + 12))) + 2,
    height: Math.max(floor, ...boxes.map(box => box.y + box.h)) + 8, noteWidth: NOTE, parts: boxes, lanes, links, loops, notes };
}
