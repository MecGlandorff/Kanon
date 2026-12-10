import test from 'node:test';
import assert from 'node:assert/strict';
import { renderFlow } from '../runtime/src/viewer/flows.js';

// Minimal executable DOM port: tests operate the rendered controls, not source text. It has no
// innerHTML, so authored text can only reach the page as text.
function surface() {
  const observers = [];
  const document = { activeElement: null, createElement: tag => new Element(tag), createElementNS: (space, tag) => new Element(tag) };
  class Element {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.attributes = {}; this.events = {}; this.className = ''; this.ownText = '';
      this.rect = { top: 0, bottom: 0, height: 0 };
      this.style = { values: {}, setProperty(name, value) { this.values[name] = String(value); } };
    }
    set textContent(value) { this.ownText = String(value); this.children = []; }
    get textContent() { return this.ownText + this.children.map(child => child.textContent).join(''); }
    append(...children) { this.children.push(...children.map(child => typeof child === 'string' ? { textContent: child, children: [], attributes: {}, className: '' } : child)); }
    replaceChildren(...children) { this.ownText = ''; this.children = []; this.append(...children); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, callback) { this.events[type] = callback; }
    click() { this.events.click?.(); }
    focus() { document.activeElement = this; }
    querySelectorAll(selector) { return all(this, selector.slice(1)); }
    querySelector(selector) { return all(this, selector.slice(1))[0] ?? null; }
    getBoundingClientRect() { return this.rect; }
  }
  const environment = { ResizeObserver: class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
  } };
  return { container: new Element('main'), document, environment, observers };
}
function descendants(node) { return node.children.flatMap(child => [child, ...descendants(child)]); }
function all(node, name) { return descendants(node).filter(child => child.className.split(' ').includes(name)); }
function control(container, label) {
  const result = descendants(container).find(node => node.attributes['aria-label'] === label);
  assert.ok(result, `Missing control: ${label}`);
  return result;
}
const row = node => node.style.values['--row'];
const stepLine = (container, number) => all(container, 'flow-step').find(node => all(node, 'flow-number')[0]?.textContent === String(number));
function model() {
  return { questions: [], flows: [
    { name: 'daily-run', sections: [{ title: 'Scenario', text: 'A real input: <script>literal & text</script>.' }, { title: 'Notes', text: 'Feeds are read once a day.' }],
      blocks: [{ title: 'Receive', summary: 'Keep the `identity`.', steps: [1] }, { title: 'Track stories', summary: 'Connect articles to memory.', steps: [2] }],
      steps: [{ number: 1, type: 'transfer', from: 'operator', to: 'worker', fanOut: 8, text: 'Keep <b>literal markup</b> & identifiers.' }, { number: 2, type: 'transfer', from: 'worker', to: 'tracker', text: 'Track the classified articles.', flow: 'story-matching' }] },
    { name: 'story-matching', sections: [], steps: [{ number: 1, type: 'transfer', from: 'tracker', to: 'llm', text: 'Judge a match.', flow: 'cached-completion' }] },
    { name: 'cached-completion', sections: [], steps: [{ number: 1, type: 'transfer', from: 'llm', to: 'cache', text: 'Look up the response.' }] },
  ] };
}
const ask = (text, checked = false) => ({ text, checked });
const draw = (ui, options) => renderFlow(ui.container, { ...ui, model: model(), trail: [{ flow: 'daily-run', step: null }], copy() {}, ...options });

test('every authored step is on the page with a copyable ID, and authored text stays literal', () => {
  const ui = surface(), copied = [];
  const instance = draw(ui, { copy: value => copied.push(value) });
  assert.match(ui.container.textContent, /A real input: <script>literal & text<\/script>\./);
  assert.match(ui.container.textContent, /Keep <b>literal markup<\/b> & identifiers\./);
  assert.deepEqual(all(ui.container, 'flow-step').map(node => node.children.map(child => child.textContent)), [
    ['1', 'operator → worker ×8', 'Keep <b>literal markup</b> & identifiers.'],
    ['2', 'worker → tracker', 'Track the classified articles.story-matching: 1 step · show here'],
  ]);
  assert.deepEqual(all(ui.container, 'flow-stage-head').map(node => node.textContent), ['ReceiveKeep the identity.', 'Track storiesConnect articles to memory.']);
  assert.equal(all(ui.container, 'flow-stage').length, 2);
  assert.ok(descendants(ui.container).some(node => node.tagName === 'code' && node.textContent === 'identity'));
  assert.ok(descendants(ui.container).some(node => node.tagName === 'a' && node.href === '#module/operator'));
  control(ui.container, 'Copy #daily-run.2').click();
  control(ui.container, 'Copy #daily-run').click();
  assert.deepEqual(copied, ['#daily-run.2', '#daily-run']);
  assert.match(ui.container.textContent, /Notes from the designNotesFeeds are read once a day\./);
  assert.equal(all(ui.container, 'flow-key')[0].textContent, 'A box is one stage. Click a step number or a flow name to copy its ID for your agent.');
  assert.equal(ui.observers[0].connected, true);
  instance.destroy();
  assert.equal(ui.observers[0].connected, false);
});

test('a question sits beside the step it cites, and an inner flow opens in place with its own', () => {
  const ui = surface(), opened = new Set(), current = model();
  current.questions = [ask('Keep which identity? See #daily-run.1.'), ask('Which model judges? See #story-matching.1.'), ask('How strict is a match? See #story-matching.1 and #cached-completion.1.'),
    ask('Who pays for the feeds?'), ask('Already settled. See #daily-run.1.', true)];
  draw(ui, { model: current, opened });
  const notes = () => all(ui.container, 'flow-aside').map(node => [row(node), node.textContent]);
  assert.deepEqual(notes(), [[row(stepLine(ui.container, 1)), 'For you Keep which identity? See #daily-run.1.'], [row(stepLine(ui.container, 2)), 'For you 2 questions inside story-matching']]);
  assert.deepEqual(all(ui.container, 'asks').map(node => all(node, 'flow-number')[0].textContent), ['1', '2']);
  assert.doesNotMatch(ui.container.textContent, /Who pays|Already settled/);
  assert.match(all(ui.container, 'flow-key')[0].textContent, /A coloured step number with a note is a question from your agent: answer it in the terminal\./);

  control(ui.container, 'Show story-matching inside step 2').click();
  assert.deepEqual([...opened], ['daily-run/story-matching/0']);
  assert.equal(ui.document.activeElement, control(ui.container, 'Hide story-matching inside step 2'));
  const inner = all(ui.container, 'flow-figure')[1];
  assert.deepEqual(all(inner, 'flow-number').map(node => [node.textContent, node.attributes['aria-label']]), [['2.1', 'Copy #story-matching.1']]);
  assert.deepEqual(notes().map(([, text]) => text), ['For you Keep which identity? See #daily-run.1.',
    'For you Which model judges? See #story-matching.1.For you How strict is a match? See #story-matching.1 and #cached-completion.1.For you 1 question inside cached-completion']);
  assert.deepEqual(all(ui.container, 'asks').map(node => all(node, 'flow-number')[0].textContent), ['1', '2.1']);

  control(ui.container, 'Show cached-completion inside step 2.1').click();
  assert.deepEqual(all(ui.container, 'flow-number').map(node => node.textContent), ['1', '2', '2.1', '2.1.1']);
  control(ui.container, 'Hide story-matching inside step 2').click();
  assert.deepEqual(all(ui.container, 'flow-number').map(node => node.textContent), ['1', '2']);
  assert.deepEqual([...opened], ['daily-run/story-matching/0/cached-completion/0']);
});

test('a nested address has breadcrumbs back to its parents and a link to the next inner flow', () => {
  const ui = surface();
  draw(ui, { trail: [{ flow: 'daily-run', step: 2 }, { flow: 'story-matching', step: null }] });
  const links = descendants(ui.container).filter(node => node.tagName === 'a' && !node.className.startsWith('figure-part')).map(node => [node.textContent, node.href]);
  assert.deepEqual(links, [['daily-run', '#flow/daily-run'], ['tracker', '#module/tracker'], ['llm', '#module/llm'], ['cached-completion', '#flow/daily-run/2/story-matching/1/cached-completion']]);
  assert.match(all(ui.container, 'flow-breadcrumbs')[0].textContent, /^daily-run › step 2 › $/);
  assert.equal(all(ui.container, 'flow-key')[0].textContent, 'A box is one step. Click a step number or a flow name to copy its ID for your agent.');
});

test('missing and cyclic inner flows are named and cannot be opened; a bracket spans the steps of a loop', () => {
  const ui = surface(), current = model();
  current.flows[0].steps[1].flow = 'daily-run';
  current.flows[0].steps.push({ number: 3, type: 'transfer', from: 'worker', to: 'tracker', text: 'Missing.', flow: 'missing' }, { number: 4, type: 'repeat', fromStep: 1, text: 'done' });
  draw(ui, { model: current });
  assert.deepEqual(all(ui.container, 'flow-inner').map(node => node.textContent), ['daily-run is missing or contains itself. Fix it in the design.', 'missing is missing or contains itself. Fix it in the design.']);
  assert.equal(descendants(ui.container).filter(node => /^(Show|Hide) /.test(node.attributes['aria-label'] ?? '')).length, 0);
  assert.equal(stepLine(ui.container, 4).children[2].textContent, 'repeat steps 1 to 3 until done');
  current.flows[2].steps.push({ number: 2, type: 'repeat', fromStep: 1, text: 'the cache answers' });
  const single = surface();
  draw(single, { model: current, trail: [{ flow: 'cached-completion', step: null }] });
  assert.equal(stepLine(single.container, 2).children[2].textContent, 'repeat step 1 until the cache answers');
  const [loop] = all(ui.container, 'flow-loop');
  assert.equal(row(loop), row(stepLine(ui.container, 1)));
  assert.equal(Number(loop.style.values['--span']), Number(row(stepLine(ui.container, 4))) - Number(row(stepLine(ui.container, 1))));
  assert.match(all(ui.container, 'flow-key')[0].textContent, /A bracket spans steps that repeat\./);
});

test('differences are drawn in place with their earlier wording, and a removed step keeps a row', () => {
  const ui = surface(), current = model();
  current.questions = [ask('Is eight enough? See #daily-run.1.'), ask('Which feeds count? See #daily-run.1. Answer: all 21.', true)];
  const changes = [
    { kind: 'step', places: ['daily-run.1'], was: 'Keep identifiers.', at: '21:02' },
    { kind: 'gone', places: ['daily-run.1'], above: false, was: 'worker → cache: store the article', stage: 'Store', at: '21:03' },
    { kind: 'gone', places: ['daily-run.2'], above: true, renumbers: true, was: 'worker → tracker: sort the articles', at: '21:03' },
    { kind: 'stage', places: ['daily-run.2'], was: 'Connect articles.', at: '21:04' },
    { kind: 'step', places: ['daily-run.2'], renumbers: true, at: '21:04' },
    { kind: 'flow', places: ['story-matching.0'], at: '21:05' },
    { kind: 'step', places: ['story-matching.1'], moved: 3, at: '21:05' },
    { kind: 'asked', places: ['daily-run.1'], text: 'Is eight enough? See #daily-run.1.', at: '21:06' },
    { kind: 'answered', places: ['daily-run.1'], text: 'Which feeds count? See #daily-run.1. Answer: all 21.', at: '21:07' },
    { kind: 'dropped', places: ['daily-run.2'], text: 'Why daily? See #daily-run.9.', at: '21:08' },
    { kind: 'gone', places: ['cached-completion.0'], above: false, was: 'llm → cache: look it up', at: '21:09' },
  ];
  draw(ui, { model: current, changes });
  assert.deepEqual(all(ui.container, 'changed').map(node => node.textContent), [
    '1operator → worker ×8Keep <b>literal markup</b> & identifiers.Until 21:02: Keep identifiers.',
    'For you Is eight enough? See #daily-run.1. New at 21:06',
    'Answered 21:07 Which feeds count? See #daily-run.1. Answer: all 21.',
    '–Removed at 21:03: worker → cache: store the article (in stage Store, removed with all its steps)',
    'Track storiesConnect articles to memory.Until 21:04: Connect articles.',
    '–Removed at 21:03: worker → tracker: sort the articles. The steps after it have new numbers.',
    '2worker → trackerTrack the classified articles.New at 21:04. The steps after it have new numbers.story-matching: 1 step · show here · 3 changes inside',
    'story-matching: 1 step · show here · 3 changes inside',
    'Removed 21:08 Why daily? See #daily-run.9.',
  ]);
  assert.deepEqual(all(ui.container, 'asks').map(node => all(node, 'flow-number')[0].textContent), ['1']);
  assert.match(all(ui.container, 'flow-key')[0].textContent, /A thick bar marks what changed, with the earlier wording in grey under it\./);
  control(ui.container, 'Show story-matching inside step 2').click();
  assert.equal(all(ui.container, 'flow-figure')[1].children[0].textContent, 'New flow at 21:05');
  // Inside a flow shown in place, an earlier step number is in that figure's numbers.
  assert.match(all(all(ui.container, 'flow-figure')[1], 'changed')[1].textContent, /Until 21:05: step 2\.3cached/);
  // A flow that lost every step still shows what was removed.
  current.flows[2].steps = [];
  const emptied = surface();
  draw(emptied, { model: current, changes, trail: [{ flow: 'cached-completion', step: null }] });
  assert.deepEqual(all(emptied.container, 'changed').map(node => node.textContent), ['–Removed at 21:09: llm → cache: look it up']);
});

test('a margin note that would overlap the one above starts lower', () => {
  const ui = surface(), current = model();
  current.questions = [ask('First? See #daily-run.1.'), ask('Second? See #daily-run.2.')];
  draw(ui, { model: current });
  const [upper, lower] = all(ui.container, 'flow-aside');
  upper.rect = { top: 100, height: 80 };
  lower.rect = { top: 130, height: 40 };
  descendants(ui.container).find(node => node.tagName === 'section').rect = { bottom: 150 };
  ui.observers[0].callback();
  assert.deepEqual([upper.style.values['--drop'], lower.style.values['--drop']], ['0px', '54px']);
  assert.equal(all(ui.container, 'flow-key')[0].style.values['--below'], '74px');
});

const classed = (container, name) => descendants(container).filter(node => node.attributes.class === name);
const now = ui => all(ui.container, 'figure-now')[0].textContent;

test('the picture walks through the steps: the arrow of a step is marked, and its text, ID, inner flow and question are under the picture', () => {
  const ui = surface(), copied = [], picked = {};
  let keys, removed;
  ui.environment.addEventListener = (type, listener) => { if (type === 'keydown') keys = listener; };
  ui.environment.removeEventListener = (type, listener) => { if (type === 'keydown') removed = listener; };
  const current = model();
  current.questions = [ask('Which feed counts? See #daily-run.2.')];
  const instance = draw(ui, { model: current, picked, copy: value => copied.push(value) });
  assert.deepEqual(all(ui.container, 'figure-part').map(node => node.textContent), ['operator', 'worker', 'tracker+', 'llminside tracker', 'cacheinside tracker']);
  assert.deepEqual(classed(ui.container, 'figure-number').map(node => node.textContent), ['1 ×8']);
  assert.deepEqual(classed(ui.container, 'figure-number ask').map(node => node.textContent), ['2', '2', '2']);   // the step with a question, and twice more on the lines to the inner parts that work in it
  assert.match(all(ui.container, 'figure-key')[0].textContent, /A part marked \+ has more inside: click it to go in\. A part in a lighter box works inside the part it names, in the step whose number stands on the dotted line between them\. A coloured number has a question for you\.$/);
  assert.match(now(ui), /Follow the flow step by step/);
  control(ui.container, 'Next step').click();
  assert.match(now(ui), /^Step 1 of 2 operator → worker ×8 Keep <b>literal markup<\/b> & identifiers\. #daily-run\.1$/);
  keys({ key: 'ArrowRight' });
  assert.equal(now(ui), 'Step 2 of 2 worker → tracker Track the classified articles. #daily-run.2What happens inside: story-matching, 1 stepFor you Which feed counts? See #daily-run.2.');
  assert.equal(classed(ui.container, 'figure-lane on').length, 1);
  assert.equal(classed(ui.container, 'figure-lane on')[0].attributes['marker-end'], 'url(#figure-head-on)');
  assert.equal(classed(ui.container, 'figure-number ask on')[0].textContent, '2');
  assert.deepEqual(all(ui.container, 'figure-side')[0].children.map(node => node.className), ['', 'muted', '']);
  descendants(ui.container).find(node => node.id === 'figure-copy').click();
  assert.deepEqual(copied, ['#daily-run.2']);
  for (const ignored of [{ target: { tagName: 'INPUT' } }, { shiftKey: true }, { ctrlKey: true }, { defaultPrevented: true }]) keys({ key: 'ArrowRight', ...ignored });
  assert.match(now(ui), /^Step 2 of 2/);
  keys({ key: 'ArrowLeft' });
  assert.match(now(ui), /^Step 1 of 2/);
  classed(ui.container, 'figure-number ask off')[0].click();
  keys({ key: 'ArrowRight' });
  assert.equal(classed(ui.container, 'figure-lane on').length, 0);
  assert.equal(classed(ui.container, 'figure-lane')[0].attributes['marker-end'], 'url(#figure-head)');
  control(ui.container, 'Previous step').click();
  assert.match(now(ui), /^Step 2 of 2/);
  instance.destroy();
  assert.equal(removed, keys);

  // A live update that puts a step before the chosen one: the same step stays chosen under its new number.
  const edited = model(), [first, second] = edited.flows[0].steps;
  edited.flows[0].steps = [first, { number: 2, type: 'transfer', from: 'worker', to: 'worker', fanOut: 4, text: 'Sort with `rules`.' }, { ...second, number: 3 }];
  edited.flows[0].blocks = [{ title: 'Receive', steps: [1] }, { title: 'Track stories', steps: [2, 3] }];
  const later = surface();
  later.environment.addEventListener = (type, listener) => { if (type === 'keydown') keys = listener; };
  draw(later, { model: edited, picked });
  assert.match(now(later), /^Step 3 of 3 worker → tracker/);
  const words = classed(later.container, 'figure-loop off')[0];
  assert.equal(words.textContent, '2 ×4 Sort with rules.');
  words.click();
  assert.match(now(later), /^Step 2 of 3 worker → worker ×4 Sort with rules\./);
  assert.equal(classed(later.container, 'figure-lane on').length, 1);
  keys({ key: 'Escape' });
  assert.match(now(later), /Follow the flow step by step/);
  // Another flow starts at its whole picture.
  later.container.replaceChildren();
  Object.assign(picked, { step: 1, part: 'llm' });
  renderFlow(later.container, { ...later, model: edited, trail: [{ flow: 'story-matching', step: null }], picked, copy() {} });
  assert.match(now(later), /Follow the flow step by step/);
  assert.equal(picked.part, null);
});

test('a part that is clicked shows what the design says about it, and the stages come back when it is clicked again', () => {
  const ui = surface(), current = model();
  current.modules = [
    { name: 'worker', kind: 'service', role: 'sorts the articles', uses: [{ name: 'tracker' }], sections: [{ title: 'Responsibility', text: 'Classify <i>every</i> article with `rules`.' }] },
    { name: 'operator', kind: 'human', uses: [{ name: 'worker' }], sections: [] },
  ];
  current.questions = [{ text: 'Is one pass enough?', checked: false, ownerType: 'module', owner: 'worker' }];
  delete current.flows[0].steps[1].flow;   // no part of this picture opens
  draw(ui, { model: current });
  const side = () => all(ui.container, 'figure-side')[0].textContent;
  const worker = all(ui.container, 'figure-part').find(node => node.children[0].textContent === 'worker');
  assert.equal(worker.textContent, 'workersorts the articles');
  assert.equal(worker.id, 'part:worker');
  assert.deepEqual(classed(ui.container, 'figure-note').map(node => node.textContent), ['operator sendsKeep <b>literal markup</b> & identifiers.']);
  assert.match(side(), /^In 2 stages1Receive\. Keep the identity\.2Track stories\. Connect articles to memory\.$/);
  worker.click();
  assert.equal(worker.attributes['aria-pressed'], 'true');
  assert.equal(side(), 'workerClassify <i>every</i> article with rules.Uses tracker · Used by operatorFor you Is one pass enough?Everything about worker');
  assert.ok(descendants(all(ui.container, 'figure-side')[0]).some(node => node.tagName === 'a' && node.href === '#module/worker'));
  classed(ui.container, 'figure-note')[0].click();
  assert.match(now(ui), /^Step 1 of 2 operator → worker ×8/);
  assert.equal(classed(ui.container, 'figure-note on').length, 1);
  assert.match(side(), /^worker/);
  all(ui.container, 'figure-part').find(node => node.textContent === 'tracker').click();
  assert.match(side(), /^trackerThis part is named in the flow and has no page in the design\.$/);
  all(ui.container, 'figure-part').find(node => node.textContent === 'tracker').click();
  assert.match(side(), /^In 2 stages/);
});

test('a picture that cannot be drawn says so and leaves the steps on the page', () => {
  const ui = surface();
  ui.document.createElementNS = () => { throw new Error('no drawing here'); };
  draw(ui);
  assert.match(ui.container.textContent, /The picture of this flow could not be drawn: no drawing here/);
  assert.equal(all(ui.container, 'flow-step').length, 2);
});

test('a part with a flow of its own is a link into it, and the part stays chosen in the picture of its inside', () => {
  const ui = surface(), picked = {}, current = model();
  ui.environment.location = { hash: '' };
  let keys;
  ui.environment.addEventListener = (type, listener) => { if (type === 'keydown') keys = listener; };
  draw(ui, { model: current, picked });
  const part = name => all(ui.container, 'figure-part').find(node => node.children[0].textContent === name);
  assert.deepEqual([part('tracker').tagName, part('tracker').href, part('tracker').textContent], ['a', '#flow/daily-run/2/story-matching', 'tracker+']);
  assert.deepEqual([part('worker').tagName, part('worker').href], ['button', undefined]);
  // A part that only works inside another is a link to the flow it works in, and says whose inside that is.
  assert.deepEqual([part('llm').href, part('llm').textContent], ['#flow/daily-run/2/story-matching', 'llminside tracker']);
  assert.deepEqual([part('cache').href, part('cache').textContent], ['#flow/daily-run/2/story-matching/1/cached-completion', 'cacheinside tracker']);
  assert.match(all(ui.container, 'figure-key')[0].textContent, /A part marked \+ has more inside: click it to go in\. A part in a lighter box works inside the part it names, in the step whose number stands on the dotted line between them\./);
  assert.equal(classed(ui.container, 'figure-link').length, 2);
  // The step that opens the flow marks the parts that work inside it.
  control(ui.container, 'Next step').click();
  assert.equal(part('llm').className, 'figure-part grey');
  control(ui.container, 'Next step').click();
  assert.deepEqual([part('llm').className, part('cache').className, part('tracker').className], ['figure-part grey on', 'figure-part grey on', 'figure-part']);

  part('tracker').click();   // the browser follows the link; the page draws the flow it points at
  ui.container.replaceChildren();
  draw(ui, { model: current, picked, trail: [{ flow: 'daily-run', step: 2 }, { flow: 'story-matching', step: null }] });
  assert.equal(part('tracker').attributes['aria-pressed'], 'true');
  assert.match(all(ui.container, 'figure-side')[0].textContent, /^trackerThis picture is inside tracker: what it does at step 2 of daily-run\./);
  assert.match(all(ui.container, 'figure')[0].className, /figure-in/);
  // Escape first lets go of the part, then leaves the part this picture is inside.
  keys({ key: 'Escape' });
  assert.equal(part('tracker').attributes['aria-pressed'], 'false');
  assert.equal(ui.environment.location.hash, '');
  keys({ key: 'Escape' });
  assert.equal(ui.environment.location.hash, '#flow/daily-run');
});

test('the bubble under a chosen part asks the agent and shows its answer; a part with nothing inside can be loaded', async () => {
  const ui = surface(), picked = {}, current = model(), sent = [];
  current.modules = [{ name: 'worker', kind: 'service', uses: [], sections: [] }, { name: 'tracker', kind: 'service', uses: [], sections: [] }];
  let feed;
  ui.environment.TextDecoder = TextDecoder;
  ui.environment.AbortController = AbortController;
  ui.environment.fetch = async (path, options) => {
    sent.push({ path, ...options, body: JSON.parse(options.body) });
    return { ok: true, body: { getReader: () => ({ read: () => new Promise((accept, reject) => {
      feed = lines => accept(lines ? { value: new TextEncoder().encode(lines) } : { done: true });
      options.signal.addEventListener('abort', () => reject(new Error('aborted')));
    }) }) } };
  };
  const settled = () => new Promise(accept => setImmediate(accept));
  const bubble = () => all(ui.container, 'figure-bubble')[0];
  const input = () => descendants(bubble()).find(node => node.tagName === 'input');
  const submit = text => { input().value = text; descendants(bubble()).find(node => node.tagName === 'form').events.submit({ preventDefault() {} }); };

  draw(ui, { model: current, picked });
  assert.equal(all(ui.container, 'figure-bubble').length, 1);
  assert.equal(bubble().hidden, true);   // no agent started this viewer: nothing to ask
  ui.container.replaceChildren();
  const agent = { label: 'Claude Code', token: 'secret', loads: true };
  const shown = name => (all(ui.container, name)[0] ?? descendants(bubble()).find(node => node.tagName === 'button' && node.textContent === name)).hidden === false;
  draw(ui, { model: current, picked, agent });
  const worker = () => all(ui.container, 'figure-part').find(node => node.children[0].textContent === 'worker');
  worker().click();
  assert.equal(bubble().hidden, false);
  assert.equal(input().placeholder, 'Ask Claude Code about worker');
  // The bubble hangs under the name of the part, not under the foot of a tall one, so that it is in sight.
  const px = (node, side) => parseInt(node.style.values[side], 10);
  assert.equal(px(bubble(), 'top'), px(worker(), 'top') + Math.min(px(worker(), 'height'), 84) + 12);
  assert.match(bubble().textContent, /The design does not say yet what happens inside worker\. Have Claude Code read the code and add it/);
  assert.deepEqual([shown('figure-offer'), shown('Stop'), shown('Close')], [true, false, true]);

  submit('What does it <b>sort</b>?');
  await settled();
  assert.deepEqual([sent[0].path, sent[0].method, sent[0].headers['X-Kanon-Token'], sent[0].headers['Content-Type']], ['/ask', 'POST', 'secret', 'application/json']);
  assert.deepEqual(sent[0].body, { part: 'worker', flow: 'daily-run', step: null, about: 'part', question: 'What does it <b>sort</b>?', load: false, earlier: [] });
  assert.match(bubble().textContent, /What does it <b>sort<\/b>\?Claude Code starts …/);
  assert.deepEqual([shown('Stop'), shown('Close')], [true, false]);
  const stopper = descendants(bubble()).find(node => node.textContent === 'Stop');
  submit('A second question while the first runs');
  await settled();
  assert.equal(sent.length, 1);
  input().value = '';
  feed('{"text":"I will look."}\n{"doing":"reads src/worker.js"}\n{"text":"It sorts by `rules`'); await settled();
  assert.match(bubble().textContent, /Claude Code reads src\/worker\.js …/);
  assert.doesNotMatch(bubble().textContent, /I will look/);   // what it said before it went to read was not the answer
  assert.equal(descendants(bubble()).find(node => node.textContent === 'Stop'), stopper);   // the same button while the answer arrives
  feed('.\\n\\nNot verified: the tests."}\n{"done":true}\n'); await settled();
  assert.match(bubble().textContent, /It sorts by rules\.Not verified: the tests\.\d+ s · 1 look in the repository · an answer, not part of the design/);
  assert.equal(input().placeholder, 'Ask a follow-up');

  // A live update draws the page again: what was asked and answered is still there, and the next question carries it.
  ui.container.replaceChildren();
  draw(ui, { model: current, picked, agent });
  assert.match(bubble().textContent, /It sorts by rules\./);
  control(ui.container, 'Next step').click();   // the step chosen when the question is sent goes with it
  submit('And then?');
  await settled();
  assert.equal(sent[1].body.step, 1);
  assert.deepEqual(sent[1].body.earlier, [{ question: 'What does it <b>sort</b>?', answer: 'It sorts by `rules`.\n\nNot verified: the tests.' }]);
  feed('{"error":"Claude Code stopped with code 1."}\n'); await settled();
  assert.match(bubble().textContent, /And then\?Claude Code stopped with code 1\./);

  descendants(bubble()).find(node => node.tagName === 'button' && node.textContent.startsWith('Have Claude Code')).click();
  await settled();
  assert.deepEqual([sent[2].body.load, sent[2].body.part, sent[2].body.earlier.length], [true, 'worker', 1]);
  feed('{"done":true}\n'); await settled();
  assert.equal(shown('figure-offer'), false);
  assert.match(bubble().textContent, /Claude Code reads the repository\. To add a part it writes under design\/, and nowhere else\./);   // no longer "changes nothing"
  // Stop ends the request, and with it the agent.
  submit('One more?');
  await settled();
  descendants(bubble()).find(node => node.textContent === 'Stop').click();
  await settled();
  assert.equal(sent[3].signal.aborted, true);
  assert.match(bubble().textContent, /One more\?Stopped\./);
  // An agent that cannot be kept to design/ is not offered a part to load, nor is a part that has an inside.
  ui.container.replaceChildren();
  draw(ui, { model: current, picked: { ...picked, talks: undefined }, agent: { label: 'Codex', token: 'secret', loads: false } });
  assert.equal(shown('figure-offer'), false);
  ui.container.replaceChildren();
  draw(ui, { model: current, picked, agent });
  descendants(bubble()).find(node => node.tagName === 'button' && node.textContent === 'Close').click();
  // With the part let go, the bubble is about the step that is chosen; closing that lets go of the step.
  assert.deepEqual([bubble().hidden, bubble().attributes['aria-label']], [false, 'Ask Claude Code about step 1']);
  descendants(bubble()).find(node => node.tagName === 'button' && node.textContent === 'Close').click();
  assert.equal(bubble().hidden, true);
});

test('walking through the steps brings a bubble to each step, in which the agent is asked about that step', async () => {
  const ui = surface(), picked = {}, sent = [];
  ui.environment.TextDecoder = TextDecoder;
  ui.environment.AbortController = AbortController;
  ui.environment.fetch = async (path, options) => { sent.push(JSON.parse(options.body)); return { ok: true, body: { getReader: () => ({ read: () => new Promise(() => {}) }) } }; };
  draw(ui, { picked, agent: { label: 'Claude Code', token: 'secret', loads: true } });
  const bubble = () => all(ui.container, 'figure-bubble')[0];
  const input = () => descendants(bubble()).find(node => node.tagName === 'input');
  assert.equal(bubble().hidden, true);
  control(ui.container, 'Next step').click();
  assert.deepEqual([bubble().hidden, bubble().attributes['aria-label'], input().placeholder], [false, 'Ask Claude Code about step 1', 'Ask Claude Code about step 1']);
  assert.match(bubble().textContent, /^1 operator → worker ×8: Keep <b>literal markup<\/b> & identifiers\./);   // the bubble states the step it stands beside
  assert.equal(all(ui.container, 'figure-offer')[0].hidden, true);   // a step is not loaded
  assert.equal(all(bubble(), 'figure-tip').length, 0);
  const first = [bubble().style.values.left, bubble().style.values.top];
  input().value = 'a draft';
  input().events.input();
  control(ui.container, 'Next step').click();
  assert.equal(bubble().attributes['aria-label'], 'Ask Claude Code about step 2');
  assert.equal(all(bubble(), 'figure-tip').length, 1);   // step 2 reaches two inner parts: the bubble points at both
  assert.notDeepEqual([bubble().style.values.left, bubble().style.values.top], first);   // it moves with the step
  assert.equal(input().value, '');
  input().value = 'Why here?';
  descendants(bubble()).find(node => node.tagName === 'form').events.submit({ preventDefault() {} });
  await new Promise(accept => setImmediate(accept));
  assert.deepEqual(sent[0], { part: 'tracker', flow: 'daily-run', step: 2, about: 'step', question: 'Why here?', load: false, earlier: [] });
  control(ui.container, 'Previous step').click();
  assert.equal(input().value, 'a draft');   // what was typed at a step is still there on the way back
});

test('the number of a step, clicked or typed, goes to that step as the arrow keys do', () => {
  const ui = surface(), picked = {};
  let keys;
  ui.environment.location = { hash: '' };
  ui.environment.addEventListener = (type, listener) => { if (type === 'keydown') keys = listener; };
  draw(ui, { picked, agent: { label: 'Claude Code', token: 'secret', loads: true } });
  const bubble = () => all(ui.container, 'figure-bubble')[0];
  const at = () => [picked.step, picked.part ?? null, bubble().attributes['aria-label'], ui.environment.location.hash];
  assert.match(all(ui.container, 'figure-key')[0].textContent, /Click a number, or type it, to go to that step\. In the bubble under the chosen step or part you ask Claude Code about it\./);
  classed(ui.container, 'figure-number')[0].click();
  assert.deepEqual(at(), [1, null, 'Ask Claude Code about step 1', '']);
  // Step 2 opens a flow: its number chooses the step all the same, and so does the number on a dotted line.
  classed(ui.container, 'figure-hit')[1].click();   // the room around a number takes the click too
  assert.deepEqual(at(), [2, null, 'Ask Claude Code about step 2', '']);
  assert.equal(classed(ui.container, 'figure-hit').length, 4);
  keys({ key: '1' });
  assert.deepEqual(at(), [1, null, 'Ask Claude Code about step 1', '']);
  classed(ui.container, 'figure-number off').at(-1).click();
  assert.deepEqual(at(), [2, null, 'Ask Claude Code about step 2', '']);
  keys({ key: '7' });   // no such step
  keys({ key: '1', target: { tagName: 'INPUT' } });   // typed into a field
  assert.equal(picked.step, 2);
  // A part that was clicked keeps its bubble while a number is chosen, as it does with the arrow keys.
  all(ui.container, 'figure-part').find(node => node.children[0].textContent === 'worker').click();
  keys({ key: '1' });
  assert.deepEqual(at(), [1, 'worker', 'Ask Claude Code about worker', '']);
});
