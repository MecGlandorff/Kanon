import { spawn } from 'node:child_process';
import { relative, win32 } from 'node:path';
import { loopText } from '../flow.js';

// The engineer's own coding agent, started once for each question asked in the viewer. To answer
// it gets tools that read and nothing else. To load a part into the design it may also write, and
// only under design/; an agent that cannot be kept to design/ does not load. The question goes in
// on standard input, never on the command line.
const tell = (name, input = {}, root) => {
  const file = input.file_path && relative(root, input.file_path).replaceAll('\\', '/');
  return name === 'Read' ? `reads ${file}` : ['Edit', 'Write'].includes(name) ? `writes ${file}`
    : name === 'Grep' ? `searches for ${input.pattern}` : name === 'Glob' ? `looks for ${input.pattern}` : 'works';
};
export const agents = {
  claude: {
    label: 'Claude Code',
    loads: true,
    command: load => ['claude', ['-p', '--restricted', '--strict-mcp-config', '--no-session-persistence', '--permission-mode', 'dontAsk',
      '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--max-turns', load ? '80' : '30',
      '--tools', load ? 'Read,Glob,Grep,Edit,Write' : 'Read,Glob,Grep', ...(load ? ['--allowedTools', 'Edit(design/**)', 'Write(design/**)'] : [])]],
    read(item, root) {
      if (item.type === 'stream_event') return item.event?.delta?.type === 'text_delta' ? [{ text: item.event.delta.text }] : [];
      if (item.type === 'assistant') return (item.message?.content ?? []).filter(part => part.type === 'tool_use').map(part => ({ doing: tell(part.name, part.input, root) }));
      if (item.type === 'result') return [item.is_error || item.subtype !== 'success' ? { error: String(item.result ?? item.subtype) } : { done: true, cost: item.total_cost_usd }];
      return [];
    },
  },
  codex: {
    label: 'Codex',
    command: () => ['codex', ['exec', '--sandbox', 'read-only', '--json', '--ephemeral', '--skip-git-repo-check', '-']],   // its writing sandbox is the whole working tree, so it only answers
    read(item) {
      if (item.type === 'item.started' && item.item?.type === 'command_execution') return [{ doing: 'reads the repository' }];
      if (item.type === 'item.completed' && item.item?.type === 'agent_message') return [{ text: item.item.text }];
      if (item.type === 'turn.completed') return [{ done: true }];
      if (item.type === 'turn.failed' || item.type === 'error') return [{ error: String(item.error?.message ?? item.message ?? 'the agent stopped') }];
      return [];
    },
  },
};

// Which agent the page may ask: the one named, else Claude Code when the viewer runs in its session.
export function chooseAgent(name, env = process.env) {
  if (name === 'none') return null;
  if (name !== undefined && !Object.hasOwn(agents, name)) throw new Error(`unknown agent "${name}"; use ${Object.keys(agents).join(', ')} or none`);
  return name ?? (env.CLAUDECODE ? 'claude' : null);
}

const clip = (value, length) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, length);

// What the agent is told. Only names the design knows and the engineer's own words go in.
export function agentPrompt(model, { part, flow, step, about, question, earlier = [], load = false }) {
  const shown = model.flows.find(item => item.name === flow);
  if (!shown) throw new Error('unknown flow');
  const names = new Set([...model.modules.map(module => module.name), ...model.flows.flatMap(item => item.modules ?? [])]);
  if (!names.has(part)) throw new Error('unknown part');
  const module = model.modules.find(item => item.name === part);
  const human = name => model.modules.find(item => item.name === name)?.kind === 'human';
  const handed = item => item?.type === 'transfer' && (human(item.to) ? item.from : item.to) === part;
  const any = shown.steps.find(item => item.number === step);
  const chosen = any?.type === 'transfer' ? any : undefined;
  // A question may be about any step the part takes part in; a loaded flow hangs under a step handed to the part.
  const at = load ? [chosen, ...shown.steps].find(item => handed(item) && !item.flow) : chosen && [chosen.from, chosen.to].includes(part) ? chosen : undefined;
  if (load && !at) throw new Error(`no step of ${flow} hands work to ${part}, so there is no step to open its inside from`);
  const place = `the part \`${part}\` in the flow \`${flow}\`${at ? `, at step ${at.number} (${at.from} -> ${at.to}: ${at.text})` : ''}`;
  const where = `Kanon's viewer, the live picture of this repository's design, which is kept as Markdown in design/`;
  if (load) return [
    `An engineer looks at ${where}. They opened ${place} to see inside it, and the design does not say yet what happens there. Add it to the design.`,
    `First read design/system.md, ${shown.file ?? `design/flows/${flow}.md`}${module ? `, ${module.file}` : ''} and one more file in design/flows/ and in design/modules/ for the format. Then read the code that \`${part}\` stands for.`,
    `Write one new file in design/flows/ with a short lower-case name. In numbered steps between parts, grouped in stages, it says what \`${part}\` does when it gets step ${at.number} of \`${flow}\`. Use the parts the design already has where they fit. For a part the design does not have yet, add a file in design/modules/ in the format of the files there. Then end step ${at.number} of \`${flow}\` with (flow: <the new name>), so that the picture opens there.`,
    `Write only what you read in the code, one line a step, in plain words. Change nothing outside design/.`,
    `End with two plain sentences: what you added, and what you could not verify.`,
  ].join('\n\n');
  const said = earlier.slice(-4).map(turn => `They asked: ${clip(turn.question, 600)}\nYou answered: ${clip(turn.answer, 1500)}`).join('\n\n');
  return [
    about === 'step' && any ? `An engineer looks at ${where}. They are at step ${any.number} of the flow \`${flow}\` (${chosen ? `${chosen.from} -> ${chosen.to}: ${chosen.text}` : loopText(any)}) and ask you a question about that step.`
      : `An engineer looks at ${where}. They clicked ${place} and ask you a question about it.`,
    `${about === 'step' && any ? `Read ${shown.file ?? 'the flow in design/flows/'} and the code that carries out this step` : module ? `Read ${module.file} and the code it describes` : 'Read the code this part stands for'} before you answer. Say what the code does now, in plain sentences, in at most 150 words, without headings, lists or bold. Name where you read it as \`path:line\`. Say what you could not verify. Change nothing.`,
    said && `Earlier in this conversation.\n\n${said}`,
    `Their question: ${clip(question, 2000)}`,
  ].filter(Boolean).join('\n\n');
}

// Start the agent and hand on what it says: { text }, { doing }, then { done } or { error }.
// The returned function stops it.
export function runAgent(name, { cwd, prompt, load = false, tell: say, start = spawn, platform = process.platform, env = process.env, limit = (load ? 20 : 5) * 60000 }) {
  const agent = agents[name];
  const [command, args] = agent.command(load);
  let over = false, rest = '', child;
  // An agent that has said its last word is given two seconds to leave by itself.
  const end = last => { if (over) return; over = true; clearTimeout(timer); say(last); setTimeout(stop, 2000).unref(); };
  // On Windows the agents are reached through the shell, which leaves the agent itself running when only the shell is stopped.
  const stop = () => { if (child?.pid && child.exitCode === null) { if (platform === 'win32') start(win32.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); else child.kill(); } };
  const timer = setTimeout(() => { end({ error: `${agent.label} did not finish in ${limit / 60000} minutes and was stopped.` }); stop(); }, limit);
  try { child = start(platform === 'win32' ? [command, ...args.map(arg => /[()*,\s]/.test(arg) ? `"${arg}"` : arg)].join(' ') : command, platform === 'win32' ? [] : args, { cwd, shell: platform === 'win32', stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' } }); }   // the shell must not find an agent of that name in the repository itself
  catch (error) { end({ error: `Could not start ${agent.label}: ${error.message}` }); return () => {}; }
  let complaint = '';
  child.on('error', error => end({ error: `Could not start ${agent.label}: ${error.message}` }));
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { complaint = (complaint + chunk).slice(-400); });
  child.stdout.on('data', chunk => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      let item;
      try { item = JSON.parse(line); } catch { continue; }
      for (const event of agent.read(item, cwd)) { if (event.done || event.error) end(event); else if (!over) say(event); }
    }
  });
  child.on('close', code => end(code === 0 ? { done: true } : { error: /is not recognized as an internal or external command/i.test(complaint) ? `${agent.label} was not found: is \`${command}\` installed and on the PATH?`
    : `${agent.label} stopped${code === null ? '' : ` with code ${code}`}. ${complaint.trim().split('\n').at(-1) ?? ''}`.trim() }));
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  return () => { end({ error: 'Stopped.' }); stop(); };
}
