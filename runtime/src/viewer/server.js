import { createServer, get } from 'node:http';
import { accessSync, constants, readFileSync, realpathSync, watch } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { dirname, posix, resolve, win32 } from 'node:path';
import { parseDesign } from '../parse.js';
import { check } from '../check.js';
import { diagram, nodeIds } from '../diagram.js';
import { flowHash, flowTrail, mainFlowNames } from '../flow.js';
import { agentPrompt, agents, runAgent } from './agent.js';

export function defaultPort(designDir) {
  let hash = 0x811c9dc5;
  for (const byte of Buffer.from(resolve(designDir), 'utf8')) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return 4700 + (hash % 200);
}

export function browserCandidates({ platform = process.platform, env = process.env, userHome = homedir() } = {}) {
  if (platform === 'darwin') {
    const names = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Arc'];
    return ['/Applications', posix.join(userHome, 'Applications')].flatMap(folder => names.map(name => posix.join(folder, `${name}.app`, 'Contents', 'MacOS', name)));
  }
  if (platform === 'win32') {
    return [env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.LOCALAPPDATA].filter(Boolean).flatMap(folder => [
      win32.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      win32.join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      win32.join(folder, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ]);
  }
  return (env.PATH ?? '').split(posix.delimiter).filter(Boolean).flatMap(folder => ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].map(name => posix.join(folder, name)));
}

export async function openWindow(url, { platform = process.platform, env = process.env, notice = console.error } = {}) {
  const browser = browserCandidates({ platform, env }).find(file => {
    try { accessSync(file, constants.X_OK); return true; } catch { return false; }
  });
  let executable = browser;
  let args = [`--app=${url}`];
  const options = { detached: true, stdio: 'ignore', windowsHide: true };
  if (!browser) {
    notice('Kanon: app mode is unavailable; opening the default browser.');
    if (platform === 'darwin') { executable = 'open'; args = [url]; }
    else if (platform === 'win32') {
      executable = env.ComSpec || 'cmd.exe';
      args = ['/d', '/v:off', '/s', '/c', 'start', '""', '"%KANON_VIEW_URL%"'];
      options.windowsVerbatimArguments = true;
      options.env = { ...env, KANON_VIEW_URL: url };
    }
    else { executable = 'xdg-open'; args = [url]; }
  }
  const child = spawn(executable, args, options);
  await new Promise((accept, reject) => { child.once('error', reject); child.once('spawn', accept); });
  child.unref();
  return { executable, args, appMode: Boolean(browser) };
}

function probe(port, designDir) {
  return new Promise(accept => {
    let settled = false;
    let deadline;
    const done = value => { if (!settled) { settled = true; clearTimeout(deadline); accept(value); } };
    const request = get({ host: '127.0.0.1', port, path: '/model', agent: false, timeout: 350 }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; if (body.length > 4 * 1024 * 1024) { request.destroy(); done(false); } });
      response.on('end', () => {
        try { done(response.statusCode === 200 && JSON.parse(body).designDir === designDir); }
        catch { done(false); }
      });
      response.on('error', () => done(false));
    });
    deadline = setTimeout(() => { request.destroy(); done(false); }, 350);
    request.on('timeout', () => { request.destroy(); done(false); });
    request.on('error', () => done(false));
  });
}

function snapshot(designDir) {
  const model = parseDesign(designDir);
  const focused = model.modules.filter(module => ['agent', 'human', 'external', 'trigger'].includes(module.kind));
  const names = new Set(focused.map(module => module.name));
  const focusedModel = { ...model, modules: focused.map(module => ({ ...module, uses: module.uses.filter(ref => names.has(ref.name)) })) };
  return { ...model, mainFlows: mainFlowNames(model), findings: check(model), nodeIds: nodeIds(model), map: diagram(model, null, null, { references: true }), focusedMap: diagram(focusedModel, null, nodeIds(model), { references: true }), focusedNames: [...names],
    routes: Object.fromEntries(model.flows.map(flow => [flow.name, diagram(model, flow)])) };
}

function viewHash(view, model) {
  if (['overview', 'map', 'flows', 'decisions', 'questions', 'slices'].includes(view)) return view;
  if (view.startsWith('module/') && model.modules.some(module => module.name === view.slice(7))) return `module/${encodeURIComponent(view.slice(7))}`;
  if (view.startsWith('flow/')) {
    if (model.flows.some(flow => flow.name === view.slice(5))) return flowHash([{ flow: view.slice(5), step: null }]).slice(1);
    return flowHash(flowTrail(view, model)).slice(1);
  }
  throw new Error(`unknown view "${view}"`);
}

export async function startViewer(directory, { port, view = 'overview', open = true, agent = null, run = runAgent, log = console.log, notice = console.error } = {}) {
  const designDir = resolve(directory);
  let model = snapshot(designDir);
  const hash = viewHash(view, model);
  const firstPort = port ?? defaultPort(designDir);
  const page = readFileSync(new URL('page.html', import.meta.url));
  const inline = page.toString().match(/<script>([\s\S]*?)<\/script>/)?.[1];
  const scriptHash = createHash('sha256').update((inline ?? '').replace(/\r\n?/g, '\n')).digest('base64');
  const vendor = readFileSync(new URL('../../vendor/mermaid.min.js', import.meta.url));
  const assets = new Map([
    ['/flow.js', { type: 'text/javascript; charset=utf-8', body: readFileSync(new URL('../flow.js', import.meta.url)) }],
    ['/figure.js', { type: 'text/javascript; charset=utf-8', body: readFileSync(new URL('../figure.js', import.meta.url)) }],
    ['/viewer/flows.js', { type: 'text/javascript; charset=utf-8', body: readFileSync(new URL('flows.js', import.meta.url)) }],
    ['/viewer/figure.js', { type: 'text/javascript; charset=utf-8', body: readFileSync(new URL('figure.js', import.meta.url)) }],
    ['/viewer/talk.js', { type: 'text/javascript; charset=utf-8', body: readFileSync(new URL('talk.js', import.meta.url)) }],
    ['/viewer/flows.css', { type: 'text/css; charset=utf-8', body: readFileSync(new URL('flows.css', import.meta.url)) }],
  ]);
  const clients = new Set();
  const token = randomBytes(16).toString('hex');   // new at every launch; the page gets it with the design
  const running = new Set();
  let server;
  let chosenPort;
  // A question for the engineer's agent. Only this page may ask: the request has to come from
  // this origin, as JSON, with this launch's token, which a page of another site cannot do unasked.
  const answer = (request, response) => {
    const refuse = (status, message) => { response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end(message); };
    const allowed = [`http://127.0.0.1:${chosenPort}`, `http://localhost:${chosenPort}`].includes(request.headers.origin)
      && request.headers['x-kanon-token'] === token && /^application\/json\b/.test(request.headers['content-type'] ?? '');
    if (!agent || !allowed) return refuse(403, 'Forbidden');
    if (running.size >= 2) return refuse(429, 'Two questions are still being answered. Wait for one, or stop it.');
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; if (body.length > 65536) request.destroy(); });
    request.on('end', () => {
      let load, prompt, stop, over = false;
      try { const asked = JSON.parse(body); load = asked?.load === true; prompt = agentPrompt(model, { ...asked, load }); }
      catch (error) { return refuse(400, error.message); }
      if (load && !agents[agent].loads) return refuse(400, `${agents[agent].label} cannot be kept to design/, so it does not add parts from the page.`);
      if (running.size >= 2) return refuse(429, 'Two questions are still being answered. Wait for one, or stop it.');
      response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
      stop = run(agent, { cwd: dirname(designDir), prompt, load, tell: event => {
        response.write(`${JSON.stringify(event)}\n`);
        if (event.done || event.error) { over = true; running.delete(stop); response.end(); }
      } });
      if (over) return;   // it could not start, and said so
      running.add(stop);
      response.on('close', () => { if (running.delete(stop)) stop(); });   // the page went away: the agent stops with it
    });
  };
  const contentTypes = { html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', js: 'text/javascript; charset=utf-8' };
  const requestHandler = (request, response) => {
    const origin = `http://127.0.0.1:${chosenPort}`;
    if (request.headers.host !== `127.0.0.1:${chosenPort}` && request.headers.host !== `localhost:${chosenPort}`) {
      response.writeHead(403); response.end('Forbidden'); return;
    }
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'self' 'sha256-${scriptHash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src ${origin} http://localhost:${chosenPort}; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`);
    const route = request.url?.split('?')[0];
    if (request.method === 'POST' && route === '/ask') { answer(request, response); return; }
    if (request.method !== 'GET') { response.writeHead(404); response.end('Not found'); return; }
    if (route === '/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
      response.write(': connected\n\n');
      if (agent) response.write(`event: agent\ndata: ${JSON.stringify({ label: agents[agent].label, loads: Boolean(agents[agent].loads), token })}\n\n`);
      response.write(`event: model\ndata: ${JSON.stringify(model)}\n\n`);
      clients.add(response);
      response.on('close', () => clients.delete(response));
    } else if (route === '/') {
      response.writeHead(200, { 'Content-Type': contentTypes.html }); response.end(page);
    } else if (route === '/model') {
      response.writeHead(200, { 'Content-Type': contentTypes.json }); response.end(JSON.stringify(model));
    } else if (route === '/vendor/mermaid.min.js') {
      response.writeHead(200, { 'Content-Type': contentTypes.js }); response.end(vendor);
    } else if (assets.has(route)) {
      const asset = assets.get(route);
      response.writeHead(200, { 'Content-Type': asset.type }); response.end(asset.body);
    } else { response.writeHead(404); response.end('Not found'); }
  };
  let refused;   // the last port the system would not give, and why
  for (let offset = 0; offset < 20 && firstPort + offset <= 65535; offset++) {
    const candidate = firstPort + offset;
    const url = `http://127.0.0.1:${candidate}/#${hash}`;
    if (await probe(candidate, designDir)) {
      log(url);
      if (open) await openWindow(url, { notice }).catch(error => notice(`Kanon: could not open a window (${error.message}); use the URL above.`));
      return { reused: true, port: candidate, url, close: async () => {} };
    }
    server = createServer(requestHandler);
    try {
      await new Promise((accept, reject) => {
        server.once('error', reject);
        server.listen(candidate, '127.0.0.1', () => { server.removeListener('error', reject); accept(); });
      });
      chosenPort = candidate;
      break;
    } catch (error) {
      // Taken, or not to be had: Windows answers EACCES for a port in a range it has set aside.
      if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
      if (error.code === 'EACCES') refused = error;
      server = null;
    }
  }
  if (!server?.listening) throw new Error(`no available viewer port in ${firstPort}–${Math.min(firstPort + 19, 65535)}${refused ? `: ${refused.message}` : ''}`);
  let debounce;
  let watcher;
  const heartbeat = setInterval(() => { for (const client of clients) client.write(': alive\n\n'); }, 15000);
  heartbeat.unref();
  let closing;
  const close = () => {
    if (closing) return closing;
    clearTimeout(debounce);
    clearInterval(heartbeat);
    watcher?.close();
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    for (const client of clients) client.end();
    for (const stop of running) stop();
    closing = new Promise(accept => { server.close(accept); server.closeAllConnections(); });
    return closing;
  };
  const stop = () => { void close(); };
  try {
    // Expand Windows short-path aliases before libuv matches notification paths.
    watcher = watch(realpathSync.native(designDir), { recursive: true }, (_event, filename) => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        try { model = snapshot(designDir); }
        catch (error) { model = { ...model, modules: [], flows: [], mainFlows: [], slices: [], decisions: [], questions: [], map: '', routes: {}, findings: [{ level: 'error', file: 'design', line: 1, message: error.message }] }; }
        const changed = String(filename ?? 'design/').replaceAll('\\', '/').replace(/[\r\n]/g, ' ');
        const event = `data: ${changed}\n\nevent: model\ndata: ${JSON.stringify(model)}\n\n`;
        for (const client of clients) client.write(event);
      }, 150);
    });
    watcher.on('error', error => { notice(`Kanon: file watcher stopped (${error.message}). Restart the viewer to reconnect.`); void close(); });
    model = snapshot(designDir);
  } catch (error) { await close(); throw error; }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const url = `http://127.0.0.1:${chosenPort}/#${hash}`;
  log(url);
  if (open) await openWindow(url, { notice }).catch(error => notice(`Kanon: could not open a window (${error.message}); use the URL above.`));
  return { server, reused: false, port: chosenPort, url, close };
}
