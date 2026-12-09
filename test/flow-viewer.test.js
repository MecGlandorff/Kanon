import test from 'node:test';
import assert from 'node:assert/strict';
import { renderFlow } from '../runtime/src/viewer/flows.js';

// Minimal executable DOM port: tests operate the rendered controls, not source text. It has no
// innerHTML, so authored text can only reach the page as text.
function surface() {
  const observers = [];
  const document = { activeElement: null, createElement: tag => new Element(tag) };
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
  const links = descendants(ui.container).filter(node => node.tagName === 'a').map(node => [node.textContent, node.href]);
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
