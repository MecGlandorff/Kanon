import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDesign } from '../runtime/src/parse.js';
import { check } from '../runtime/src/check.js';
import { childTrail, citedSteps, differences, flowHash, flowTrail, insideTrail, loopText, mainFlowNames, parentTrail, processBlocks } from '../runtime/src/flow.js';

function design(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'kanon-flow-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(new URL('fixtures/clean/design', import.meta.url), root, { recursive: true });
  unlinkSync(join(root, 'flows/process.md'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, 'flows', `${name}.md`), text);
  return parseDesign(root);
}
const rootText = '## Scenario\nA parcel moves through the workshop.\n\n## Steps\n### Receive\nKeep the original parcel identity.\n1. operator -> worker: receive parcel\n2. worker -> queue: queue parcel\n\n### Process\nInspect the parcel before delivery.\n3. worker -> worker: process parcel (flow: inspect)\n';
const nestedText = '## Steps\n1. worker -> queue: load parcel (flow: read)\n2. worker -> operator: return result\n';
const leafText = '## Steps\n1. queue -> worker: read the queued parcel\n';

test('Markdown block headings group existing steps without changing their IDs or source lines', t => {
  const model = design(t, { delivery: rootText, inspect: nestedText, read: leafText });
  assert.deepEqual(check(model), []);
  const flow = model.flows.find(item => item.name === 'delivery');
  assert.equal(flow.steps[2].flow, 'inspect');
  assert.equal(flow.steps[2].text, 'process parcel');
  assert.equal(flow.steps[2].line, 12);
  const blocks = processBlocks(flow);
  assert.deepEqual(blocks.map(block => [block.title, block.summary, block.steps.map(step => step.number)]), [
    ['Receive', 'Keep the original parcel identity.', [1, 2]],
    ['Process', 'Inspect the parcel before delivery.', [3]],
  ]);
  assert.deepEqual(mainFlowNames(model), ['delivery']);
});

test('flat flows and ungrouped leading steps keep every original step', t => {
  const model = design(t, { flat: '## Steps\n1. operator -> worker: start\n2. worker -> queue x8: enqueue\n3. repeat from 1 until done\n', mixed:'## Steps\n1. operator -> worker: start\n### Work\n2. worker -> queue: enqueue\n3. queue -> worker: finish\n' });
  assert.deepEqual(check(model), []);
  const flat = processBlocks(model.flows.find(flow => flow.name === 'flat'));
  assert.deepEqual(flat.map(block => [block.title, block.steps.map(step => step.number)]), [[undefined, [1]], [undefined, [2]], [undefined, [3]]]);
  assert.deepEqual(processBlocks(model.flows.find(flow => flow.name === 'mixed')).map(block => [block.title, block.steps.map(step => step.number)]), [[undefined, [1]], ['Work', [2, 3]]]);
});

test('invalid references, empty groups, and missing targets report the source line', t => {
  const model = design(t, { invalid: '## Steps\n### Empty\n### Work\n1. worker -> queue: read (flow: )\n2. worker -> queue: read (flow: ../secret)\n3. worker -> queue: read (flow: absent)\n4. repeat from 1 until done (flow: absent)\n5. worker -> queue: read (flow: unclosed\n' });
  assert.deepEqual(check(model).map(finding => [finding.line, finding.message]), [
    [2, 'flow block has no steps'],
    [4, 'invalid flow reference; use a trailing (flow: name) on a transfer step'],
    [5, 'invalid flow reference; use a trailing (flow: name) on a transfer step'],
    [7, 'invalid flow reference; use a trailing (flow: name) on a transfer step'],
    [8, 'invalid flow reference; use a trailing (flow: name) on a transfer step'],
    [6, 'step references unknown flow "absent"'],
  ]);
});

test('self references and indirect cycles are errors while shared subflows are allowed', t => {
  const cyclic = design(t, { self: '## Steps\n1. worker -> queue: read (flow: self)\n', a:'## Steps\n1. worker -> queue: read (flow: b)\n', b:'## Steps\n1. worker -> queue: read (flow: a)\n' });
  assert.deepEqual(check(cyclic).map(finding => [finding.file, finding.line, finding.message]), [
    ['design/flows/b.md', 2, 'nested flow cycle through "a"'],
    ['design/flows/self.md', 2, 'a flow cannot reference itself'],
  ]);
  assert.deepEqual(mainFlowNames(cyclic), []);
  const shared = design(t, { a:'## Steps\n1. worker -> queue: read (flow: read)\n', b:'## Steps\n1. worker -> queue: read (flow: read)\n', read:leafText });
  assert.deepEqual(check(shared), []);
  assert.deepEqual(mainFlowNames(shared), ['a', 'b']);
});

test('deep acyclic nesting does not depend on the JavaScript recursion limit', t => {
  const model = design(t, {});
  model.flows = Array.from({ length: 12000 }, (_, index) => ({ name:`flow-${index}`, file:`design/flows/flow-${index}.md`, steps:[{ number:1, type:'transfer', from:'worker', to:'queue', text:'read', line:2, ...(index < 11999 ? { flow:`flow-${index + 1}` } : {}) }] }));
  assert.deepEqual(check(model), []);
  assert.deepEqual(mainFlowNames(model), ['flow-0']);
});

test('nested addresses round trip literal names and validate every parent step', t => {
  const special = 'café 100% & prototype';
  const model = design(t, { delivery:rootText.replace('inspect', special), [special]:nestedText, read:leafText });
  const trail = [{ flow:'delivery', step:3 }, { flow:special, step:1 }, { flow:'read', step:null }];
  const hash = flowHash(trail);
  assert.deepEqual(flowTrail(hash, model), trail);
  assert.equal(flowHash(parentTrail(trail)), '#flow/delivery/3/caf%C3%A9%20100%25%20%26%20prototype');
  assert.equal(flowHash(parentTrail(trail, 0)), '#flow/delivery');
  assert.deepEqual(childTrail(parentTrail(trail), { number:1, flow:'read' }), trail);
  for (const bad of ['#flow/missing', '#flow/delivery/2/read', '#flow/delivery/03/read', '#flow/delivery/3', '#flow/%xx']) assert.throws(() => flowTrail(bad, model), undefined, bad);
  const stale = structuredClone(model);
  stale.flows.find(flow => flow.name === 'delivery').steps[2].flow = 'read';
  assert.throws(() => flowTrail(hash, stale), /does not open/);
});

test('a question is placed only at the steps whose IDs it cites', t => {
  const special = 'café 100% & prototype';
  const model = design(t, { delivery: rootText.replace('inspect', special), [special]: nestedText, read: leafText });
  assert.deepEqual(citedSteps('Which parcel? See #delivery.1, #delivery.3. And #read.1; not #delivery.12, #delivery or #absent.1.', model), ['delivery.1', 'delivery.3', 'read.1']);
  assert.deepEqual(citedSteps(`Inside #${special}.2.`, model), [`${special}.2`]);
  assert.deepEqual(citedSteps('No step is named here, only #worker.', model), []);
});

const seenText = '## Steps\n### Receive\nKeep the original parcel identity.\n1. operator -> worker: receive parcel\n2. worker -> queue: queue parcel\n\n### Process\nInspect the parcel before delivery.\n3. worker -> worker: process parcel\n4. worker -> operator: return the result\n5. repeat from 2 until the queue is empty\n';
const earlier = change => change.moved ? `step ${change.moved}` : change.loop ? loopText(change.loop) : change.was;   // as the page words it
const brief = found => found.map(change => [change.kind, change.text ?? change.places[0], earlier(change)]);
const ask = (text, checked = false) => ({ text, checked });

test('one added step is one difference: later steps, their loop and the questions citing them only renumber', t => {
  const seen = design(t, { delivery: seenText });
  const model = design(t, { delivery: seenText
    .replace('1. operator -> worker: receive parcel\n2.', '1. operator -> worker: receive parcel\n2. worker -> worker: weigh parcel\n3.')
    .replace('3. worker -> worker: process', '4. worker -> worker: process').replace('4. worker -> operator', '5. worker -> operator').replace('5. repeat from 2', '6. repeat from 3') });
  seen.questions = [ask('May a parcel wait in the queue overnight? See #delivery.2.')];
  model.questions = [ask('May a parcel wait in the queue overnight? See #delivery.3.')];
  assert.deepEqual(check(model), []);
  assert.deepEqual(differences(seen, model).map(({ id, ...change }) => change), [{ kind: 'step', places: ['delivery.2'], renumbers: true }]);
  assert.deepEqual(differences(seen, seen), []);
  // Rewording the step a loop returns to marks that step, not the loop.
  const reworded = design(t, { delivery: seenText.replace('2. worker -> queue: queue parcel', '2. worker -> queue: queue the parcel') });
  reworded.questions = seen.questions;
  assert.deepEqual(brief(differences(seen, reworded)), [['step', 'delivery.2', 'queue parcel']]);
});

test('a removed step and a reworded neighbour are told apart, and what was removed stays on the list', t => {
  const seen = design(t, { delivery: seenText, old: leafText });
  const model = design(t, { fresh: leafText, delivery: seenText
    .replace('Keep the original parcel identity.', 'Keep the parcel identity and its weight.')
    .replace('2. worker -> queue: queue parcel', '2. worker -> queue x3: queue parcel')
    .replace('3. worker -> worker: process parcel\n4. worker -> operator: return the result\n5. repeat from 2', '3. worker -> operator: return the checked result\n4. repeat from 1') });
  seen.questions = [ask('What is the retry delay? See #delivery.2.'), ask('Who may cancel a parcel?'), ask('Settled long ago.', true)];
  model.questions = [ask('What is the retry delay? One minute. See #delivery.2.', true), ask('Is a weight limit needed? See #delivery.2.'), ask('Settled long ago.', true), ask('Recorded from the brief.', true)];
  assert.deepEqual(check(model), []);
  const found = differences(seen, model);
  assert.deepEqual(brief(found), [
    ['stage', 'delivery.1', 'Keep the original parcel identity.'],
    ['step', 'delivery.2', 'worker → queue: queue parcel'],
    ['gone', 'delivery.3', 'worker → worker: process parcel'],
    ['step', 'delivery.3', 'return the result'],
    ['step', 'delivery.4', 'repeat steps 2 to 4 until the queue is empty'],
    ['flow', 'fresh.0', undefined],
    ['answered', 'What is the retry delay? One minute. See #delivery.2.', undefined],
    ['asked', 'Is a weight limit needed? See #delivery.2.', undefined],
    ['answered', 'Recorded from the brief.', undefined],
    ['dropped', 'Who may cancel a parcel?', undefined],
  ]);
  // The removed step was the first of its stage, so it is drawn over the step that now leads that stage.
  assert.deepEqual([found[2].above, found[2].renumbers, found[6].places], [true, true, ['delivery.2']]);
});

test('a moved step is one difference, and a removed question follows its step or loses its place with it', t => {
  const seen = design(t, { delivery: seenText });
  seen.questions = [ask('Is processing needed at all? See #delivery.3.'), ask('Who reads the result? See #delivery.4.')];
  const moved = design(t, { delivery: seenText.replace('3. worker -> worker: process parcel\n4. worker -> operator: return the result', '3. worker -> operator: return the result\n4. worker -> worker: process parcel') });
  moved.questions = seen.questions;
  assert.deepEqual(brief(differences(seen, moved)), [['step', 'delivery.3', 'step 4']]);
  // A step added where the moved one was does not take its earlier wording, and only real renumbering is announced.
  const both = design(t, { delivery: seenText.replace('3. worker -> worker: process parcel\n4. worker -> operator: return the result\n5. repeat',
    '3. worker -> operator: return the result\n4. worker -> worker: process parcel\n5. worker -> operator: file the receipt\n6. repeat') });
  both.questions = seen.questions;
  assert.deepEqual(differences(seen, both).map(change => [change.places[0], earlier(change), change.renumbers]), [['delivery.3', 'step 4', false], ['delivery.5', undefined, true]]);
  const swapped = design(t, { delivery: seenText.replace('1. operator -> worker: receive parcel', '1. operator -> worker: weigh parcel').replace('is empty\n', 'is empty\n6. operator -> worker: receive parcel\n') });
  swapped.questions = seen.questions;
  assert.deepEqual(differences(seen, swapped).map(change => [change.places[0], earlier(change), change.renumbers]), [['delivery.1', undefined, false], ['delivery.6', 'step 1', false]]);
  // Two steps that change places are each marked, and the step between them is left alone.
  const traded = design(t, { delivery: seenText.replace('1. operator -> worker: receive parcel', '1. worker -> worker: process parcel').replace('3. worker -> worker: process parcel', '3. operator -> worker: receive parcel') });
  traded.questions = seen.questions;
  assert.deepEqual(brief(differences(seen, traded)), [['step', 'delivery.1', 'step 3'], ['step', 'delivery.3', 'step 1']]);
  // A step replaced by an unlike one is a new step and a removed one, and a difference is known by what was there before.
  const replaced = text => { const model = design(t, { delivery: seenText.replace('worker -> worker: process parcel', text) }); model.questions = seen.questions; return differences(seen, model); };
  assert.deepEqual(brief(replaced('worker -> remote: bill the customer')), [['step', 'delivery.3', undefined], ['gone', 'delivery.4', 'worker → worker: process parcel']]);
  assert.equal(replaced('worker -> worker: process the parcel')[0].id, replaced('worker -> remote: bill the customer')[1].id);
  // A new flow reference does not make one step two.
  // "New numbers" is about the step that follows: here step 3 keeps its number, and a step added further on does not change that.
  const requeued = design(t, { delivery: seenText.replace('worker -> queue: queue parcel', 'operator -> remote: bill it').replace('5. repeat from 2', '5. operator -> operator: file the receipt' + String.fromCharCode(10) + '6. repeat from 3') });
  requeued.questions = seen.questions;
  assert.deepEqual(differences(seen, requeued).map(change => [change.kind, change.places[0], earlier(change), change.renumbers]).slice(0, 3),
    [['step', 'delivery.2', undefined, false], ['gone', 'delivery.2', 'worker → queue: queue parcel', false], ['step', 'delivery.5', undefined, true]]);
  const opened = design(t, { delivery: seenText.replace('process parcel', 'process parcel (flow: inspect-and-weigh)'), 'inspect-and-weigh': '## Steps' + String.fromCharCode(10) + '1. worker -> worker: weigh it' });
  opened.questions = seen.questions;
  assert.deepEqual(brief(differences(seen, opened)).slice(0, 1), [['step', 'delivery.3', 'worker → worker: process parcel']]);
  const removed = design(t, { delivery: seenText.replace('3. worker -> worker: process parcel\n4. worker', '3. worker').replace('5. repeat from 2', '4. repeat from 2') });
  removed.questions = [];
  assert.deepEqual(differences(seen, removed).map(change => [change.kind, change.places]), [['gone', ['delivery.3']], ['dropped', []], ['dropped', ['delivery.3']]]);
});

test('only wording counts: no false mark for spacing or a broken loop, and no heading or look-alike question is lost', t => {
  const seen = design(t, { delivery: seenText });
  // A design compared with itself has no differences, also with a loop that points at no step.
  const odd = design(t, { delivery: seenText.replace('5. repeat from 2', '5. repeat from 9') });
  odd.questions = [ask('Who reads the result?'), ask('Who reads the result? The operator.', true), ask('Is it kept? See #delivery.1.'), ask('Is it kept? See #delivery.2.')];
  assert.deepEqual(differences(odd, odd), []);
  assert.deepEqual(differences(seen, design(t, { delivery: seenText.replace('receive parcel\n', 'receive  parcel \n') })), []);
  // Questions that differ only in the step they cite are told apart.
  const twins = odd.questions.slice(2);
  const asking = questions => ({ ...seen, questions });
  assert.deepEqual(brief(differences(asking(twins), asking([...twins, ask('Is it kept? See #delivery.4.')]))), [['asked', 'Is it kept? See #delivery.4.', undefined]]);
  assert.deepEqual(brief(differences(asking(twins), asking([twins[1]]))), [['dropped', 'Is it kept? See #delivery.1.', undefined]]);
  // An answer takes the place of the question most like it.
  const pays = [ask('Who pays for a return?'), ask('Who pays for a return the customer refused?')];
  assert.deepEqual(brief(differences(asking(pays), asking([ask('Who pays for a return the customer refused? The sender.', true)]))),
    [['answered', 'Who pays for a return the customer refused? The sender.', undefined], ['dropped', 'Who pays for a return?', undefined]]);
  // Where a heading stands is not compared: two headings that change places leave no mark.
  const [receive, process] = ['### Receive\nKeep the original parcel identity.', '### Process\nInspect the parcel before delivery.'];
  assert.deepEqual(differences(seen, design(t, { delivery: seenText.replace(receive, '###').replace(process, receive).replace('###\n', `${process}\n`) })), []);
  // A removed stage heading keeps a row over the first of its steps that is still there.
  const merged = design(t, { delivery: seenText.replace('\n\n### Process\nInspect the parcel before delivery.\n', '\n') });
  assert.deepEqual(differences(seen, merged).map(({ id, ...change }) => change), [{ kind: 'stage-gone', places: ['delivery.3'], above: true, was: 'stage Process. Inspect the parcel before delivery.' }]);
  // A heading with a new title over the same first step is that heading reworded.
  assert.deepEqual(brief(differences(seen, design(t, { delivery: seenText.replace('### Process', '### Inspect') }))), [['stage', 'delivery.3', 'Process. Inspect the parcel before delivery.']]);
  // A heading that keeps its title is the same heading, also when a step is added above its first.
  const led = design(t, { delivery: seenText.replace('Inspect the parcel before delivery.', 'Weigh and inspect the parcel.').replace('3. worker -> worker: process parcel', '3. worker -> worker: weigh it').replace('4. worker -> operator', '4. worker -> worker: process parcel' + String.fromCharCode(10) + '5. worker -> operator').replace('5. repeat', '6. repeat') });
  led.questions = seen.questions;
  assert.deepEqual(brief(differences(seen, led)).filter(([kind]) => kind.startsWith('stage')), [['stage', 'delivery.3', 'Inspect the parcel before delivery.']]);
  // A stage that went with all its steps has no row of its own, so its steps name it.
  const cut = design(t, { delivery: seenText.slice(0, seenText.indexOf('\n### Process')) });
  assert.deepEqual([differences(seen, cut)[0].was, differences(seen, cut)[0].stage], ['worker → worker: process parcel', 'Process']);
});

test('the inside of a part is the nearest flow that a step handed to it opens', () => {
  const step = (number, from, to, flow) => ({ number, type: 'transfer', from, to, text: 't', flow });
  const design = { modules: [{ name: 'person', kind: 'human' }], flows: [
    { name: 'main', steps: [step(1, 'person', 'app'), step(2, 'app', 'search', 'node'), step(3, 'app', 'person', 'report'), step(4, 'app', 'scorer')] },
    { name: 'node', steps: [step(1, 'search', 'scorer', 'score'), step(2, 'search', 'memory')] },
    { name: 'score', steps: [step(1, 'scorer', 'weights')] },
    { name: 'report', steps: [step(1, 'app', 'printer')] },
    { name: 'other', steps: [step(1, 'bench', 'search'), step(2, 'bench', 'app')] },
  ] };
  const at = (trail, part) => { const found = insideTrail(design, trail, part); return found && flowHash(found); };
  const main = [{ flow: 'main', step: null }];
  assert.equal(at(main, 'search'), '#flow/main/2/node');
  assert.equal(at(main, 'scorer'), '#flow/main/2/node/1/score');     // two flows down, through the flow that search opens
  assert.equal(at(main, 'weights'), '#flow/main/2/node/1/score');    // not in this flow: where it works
  assert.equal(at(main, 'memory'), '#flow/main/2/node');
  assert.equal(at(main, 'app'), '#flow/main/3/report');              // handed to a person: opened by the part that hands it over
  assert.equal(at(main, 'person'), null);
  assert.equal(at([{ flow: 'main', step: 2 }, { flow: 'node', step: null }], 'search'), null);   // already inside it
  assert.equal(at([{ flow: 'other', step: null }], 'search'), '#flow/main/2/node');              // drawn under another main flow
  assert.equal(at([{ flow: 'other', step: null }], 'bench'), null);
});
