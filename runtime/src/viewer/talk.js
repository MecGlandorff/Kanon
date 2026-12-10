// The speech bubble beside what is chosen in the picture: a part, or a step, which it then states.
// The engineer asks their own coding agent about it and reads the answer there; for a part whose
// inside is not in the design, an agent that can be kept to design/ can be told to read the code
// and add it. `state.talks` keeps what was asked of each part and step, so an answer goes on
// arriving and stays readable while the page redraws for a live update. An answer reaches the page
// as text only.
export function renderTalk(bubble, { subject, flow, step, agent, state, close, settle, element, prose, button, environment }) {
  const { part, name } = subject;
  const talks = state.talks ??= new Map();
  const talk = talks.get(subject.key) ?? talks.set(subject.key, { turns: [], draft: '' }).get(subject.key);
  const busy = () => talk.turns.some(turn => !turn.done);
  const ask = (question, load = false) => {
    const turn = { question, load, answer: '', doing: 'starts', read: 0, started: Date.now() };
    // The server uses the last four answered questions; no more is sent than that.
    const earlier = talk.turns.filter(item => item.done && !item.error && !item.load).slice(-4).map(item => ({ question: item.question.slice(0, 600), answer: item.answer.slice(0, 1500) }));
    talk.turns.push(turn);
    turn.stop = send(agent, { part, flow, step: step(), about: subject.step ? 'step' : 'part', question, load, earlier }, event => {
      if (turn.done) return;
      if (event.text) turn.answer += event.text;
      if (event.doing) { turn.doing = event.doing; turn.read++; turn.answer = ''; }   // what it said before it went to read was not the answer yet
      if (event.done || event.error) Object.assign(turn, { done: true, error: event.error, seconds: Math.round((Date.now() - turn.started) / 1000) });
      state.repaint?.();
    }, environment);
    state.repaint?.();
  };

  const log = element('div', 'figure-said');
  const form = element('form', 'figure-asking');
  const input = element('input');
  input.id = 'figure-ask';
  input.type = 'text';
  input.autocomplete = 'off';
  input.value = talk.draft;
  input.setAttribute('aria-label', `Ask ${agent.label} about ${name}`);
  input.addEventListener('input', () => { talk.draft = input.value; });
  form.append(input);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || busy()) return;
    talk.draft = input.value = '';
    ask(question);
  });
  // The controls are made once and shown or hidden, so one that has the focus or is being clicked stays while an answer arrives.
  const offer = element('p', 'figure-offer');
  offer.append(prose('span', '', `The design does not say yet what happens inside \`${part}\`. `), button('', `Have ${agent.label} read the code and add it`, () => { if (!busy()) ask('', true); }));
  const stopper = button('', 'Stop', () => talk.turns.filter(turn => !turn.done).forEach(turn => turn.stop()));
  const closer = button('', 'Close', close);
  const foot = element('p', 'figure-foot');
  foot.append(stopper, closer);
  const says = element('p', 'muted');
  bubble.append(...(subject.lead ? [subject.lead] : []), says, log, form, offer, foot);

  const paint = () => {
    log.replaceChildren();
    for (const turn of talk.turns) {
      log.append(prose('p', 'figure-asked', turn.load ? `Add what happens inside \`${part}\` to the design.` : turn.question));
      for (const paragraph of turn.answer.split(/\n\s*\n/)) if (paragraph.trim()) log.append(prose('p', '', paragraph.trim()));
      if (turn.error) log.append(element('p', 'diagram-error', turn.error));
      const read = turn.read ? ` · ${turn.read} look${turn.read === 1 ? '' : 's'} in the repository` : '';
      log.append(element('p', 'muted', turn.done ? `${turn.seconds} s${read}${turn.load ? '' : ' · an answer, not part of the design'}` : `${agent.label} ${turn.doing} …`));
    }
    input.placeholder = talk.turns.length ? 'Ask a follow-up' : `Ask ${agent.label} about ${name}`;
    says.textContent = talk.turns.some(turn => turn.load) ? `${agent.label} reads the repository. To add a part it writes under design/, and nowhere else.`
      : `${agent.label} answers. It reads the repository and changes nothing.`;
    says.hidden = !talk.turns.length;   // until something is asked the bubble stays small
    offer.hidden = !(subject.unknown && agent.loads && !talk.turns.some(turn => turn.load && !turn.error));
    stopper.hidden = !busy();
    closer.hidden = busy();
    settle();
  };
  state.repaint = paint;
  paint();
}

// One question to the viewer's server, which starts the agent. `tell` gets what the agent says:
// { text }, { doing }, then { done } or { error }. The returned function stops the agent.
function send(agent, asked, tell, { fetch, TextDecoder, AbortController }) {
  const control = new AbortController();
  (async () => {
    try {
      const response = await fetch('/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kanon-Token': agent.token }, body: JSON.stringify(asked), signal: control.signal });
      if (!response.ok) { tell({ error: await response.text() }); return; }
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const lines = (rest + decoder.decode(value, { stream: true })).split('\n');
        rest = lines.pop();
        for (const line of lines) if (line) tell(JSON.parse(line));
      }
      tell({ error: 'The answer broke off.' });   // nothing after { done } or { error } is heard
    } catch (error) { tell({ error: control.signal.aborted ? 'Stopped.' : `The viewer did not answer: ${error.message}` }); }
  })();
  return () => control.abort();
}
