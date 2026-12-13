// Browser daemon for agent-played hospital simulations: one isolated EHR server and one Edge window per agent,
// each with its own sign-in, driven by short commands so cheap agents can work the UI through Bash.
//
//   node scripts/sim-browser.mjs start [--lang et|en] [--dir <run folder>] [--resume] [--no-help]   (keep it running in the background)
//   --resume retains completed task metrics and the database in an existing run folder; sign in again after restarting.
//   --no-help hides the in-app Help documents, to test whether the UI can be used without a manual.
//   --source <folder> serves a frozen source copy while command clients keep using this daemon's state file.
//   Several sessions at once: give each its own daemon with SIM_BROWSER=<name> on every command, e.g. SIM_BROWSER=review node scripts/sim-browser.mjs start
//   node scripts/sim-browser.mjs open <agent>              new browser for the agent at the sign-in page
//   node scripts/sim-browser.mjs snap <agent>              what the agent sees, with element refs like [ref=e12]
//   node scripts/sim-browser.mjs click <agent> <ref>
//   node scripts/sim-browser.mjs fill <agent> <ref> <text>
//   node scripts/sim-browser.mjs select <agent> <ref> <option text>
//   node scripts/sim-browser.mjs press <agent> <key>       e.g. Enter, Escape, Tab
//   node scripts/sim-browser.mjs goto <agent> <path>       e.g. /
//   node scripts/sim-browser.mjs shot <agent> [name]       screenshot into the run folder; prints its path
//   node scripts/sim-browser.mjs api <agent> <path>        GET an /api/ehr path with the agent's sign-in (director only: SIM_DIRECTOR=1)
//   node scripts/sim-browser.mjs clock [YYYY-MM-DDTHH:MM]  show or move the EHR clock forward (Tallinn time); reloads every agent's page (moving it: director only)
//   node scripts/sim-browser.mjs task <agent> begin <id> <label...> | end <status> <evidence...>
//   node scripts/sim-browser.mjs phase <agent> find|act
//   node scripts/sim-browser.mjs metrics <agent|all>
//   node scripts/sim-browser.mjs scroll <agent> up|down|left|right [pixels] [ref]
//   node scripts/sim-browser.mjs viewport <agent> <width> <height>
//   node scripts/sim-browser.mjs stop
//   node scripts/sim-browser.mjs selftest
// Actions print the page after the action, so an agent rarely needs a separate snap. Refs change with every snapshot.
// Estonian is the default language: the browsers ask for et-EE and the organisation setting follows the browser.
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdir, readFile, writeFile, appendFile, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = fileURLToPath(new URL('../', import.meta.url));
const [command, ...args] = process.argv.slice(2);
// One daemon per name: SIM_BROWSER=<name> lets sessions run their own side by side (the self-check uses "selftest").
const instance = command === 'selftest' ? 'selftest' : process.env.SIM_BROWSER || '';
if (instance && !/^[\w-]{1,40}$/.test(instance)) throw new Error('SIM_BROWSER uses letters, digits, - and _.');
const stateFile = path.join(repository, '.local-data', `sim-browser${instance ? '-' + instance : ''}.json`);
// Undo Git Bash's conversion of root-relative URLs to Windows paths.
const local = target => {
  const value = String(target || '/').replace(/\\/g, '/'), at = value.indexOf('/api/ehr/');
  return at >= 0 ? value.slice(at) : value.replace(/^[a-z]:\/.*?\/(?:Git|PortableGit)(?=\/|$)/i, '') || '/';
};
const flag = (name, fallback) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : fallback; };

async function startDaemon() {
  const { chromium } = await import('playwright');
  const language = flag('--lang', 'et');
  const noHelp = args.includes('--no-help');
  if (!['et', 'en'].includes(language)) throw new Error('--lang is et or en');
  const sourceRoot = path.resolve(flag('--source', repository));
  const runDir = path.resolve(flag('--dir', path.join(repository, '.local-data', 'sim-runs', new Date().toISOString().replace(/[:.]/g, '-'))));
  await mkdir(runDir, { recursive: true });
  const metricsFile = path.join(runDir, 'metrics.json');
  const tasks = args.includes('--resume') ? JSON.parse(await readFile(metricsFile, 'utf8')) : [];
  assert.ok(Array.isArray(tasks) && tasks.every(task => task.endedAt), 'Resume requires completed tasks; end active tasks before stopping.');
  // The database lives in the run folder, so a finished run can be inspected or replayed from its end state.
  const server = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], {
    cwd: sourceRoot, env: { ...process.env, EHR_CLOCK_MODE: 'fixed', EHR_DB_PATH: path.join(runDir, 'ehr'), EHR_SIMULATION: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let serverOutput = '';
  server.stderr.on('data', chunk => { serverOutput += chunk; });
  const baseURL = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The EHR server did not start: ' + serverOutput)), 15000);
    server.stdout.on('data', chunk => {
      serverOutput += chunk;
      const match = serverOutput.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match && Number(match[1]) > 0) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('The EHR server exited ' + code + ': ' + serverOutput)); });
  });
  const browser = await chromium.launch({ channel: 'msedge', headless: !args.includes('--headed') });
  const agents = new Map();
  const traceFile = path.join(runDir, 'commands.jsonl');
  const blankCounts = () => ({ commands: 0, clicks: 0, explicitScrollCommands: 0, explicitScrollEvents: 0, explicitScrollPixels: 0, automaticScrollEvents: 0, automaticScrollPixels: 0, inputs: 0, selects: 0, keypresses: 0, failures: 0, commandExecutionMs: 0 });
  const countsFor = task => task && [task.totals, task.phases[task.phase]];
  const add = (task, key, amount = 1) => { for (const counts of countsFor(task) || []) counts[key] += amount; };
  const saveMetrics = () => writeFile(metricsFile, JSON.stringify(tasks, null, 2));

  async function open(name) {
    if (!/^[\w-]{1,40}$/.test(name || '')) throw new Error('Agent names use letters, digits, - and _.');
    await agents.get(name)?.context.close();
    const context = await browser.newContext({ baseURL, locale: language === 'et' ? 'et-EE' : 'en-GB', timezoneId: 'Europe/Tallinn', viewport: { width: 1440, height: 1000 } });
    if (noHelp) await context.route('**/api/ehr/ops/docs**', route => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Help is not available in this simulation.' }) }));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const agent = { context, page, errors: [], task: null, scrollSource: 'automatic' };
    await context.exposeBinding('__simEvent', (_source, event) => {
      if (!agent.task) return;
      if (event.type === 'click') add(agent.task, 'clicks');
      else {
        const prefix = agent.scrollSource === 'explicit' ? 'explicit' : 'automatic';
        add(agent.task, prefix + 'ScrollEvents');
        add(agent.task, prefix + 'ScrollPixels', event.distance);
      }
    });
    await context.addInitScript(() => {
      const positions = new WeakMap();
      document.addEventListener('click', event => { if (event.isTrusted) window.__simEvent({ type: 'click' }); }, true);
      document.addEventListener('scroll', event => {
        const target = event.target === document ? document.scrollingElement : event.target;
        if (!target) return;
        const previous = positions.get(target) || [0, 0];
        const current = [target.scrollLeft, target.scrollTop];
        positions.set(target, current);
        window.__simEvent({ type: 'scroll', distance: Math.abs(current[0] - previous[0]) + Math.abs(current[1] - previous[1]) });
      }, true);
    });
    page.on('pageerror', error => agent.errors.push('Page error: ' + error.message));
    page.on('console', message => { if (message.type() === 'error') agent.errors.push('Console error: ' + message.text()); });
    page.on('dialog', dialog => { agent.errors.push(`Browser ${dialog.type()} "${dialog.message()}" was accepted.`); dialog.accept(); });
    agents.set(name, agent);
    await page.goto('/');
    return agent;
  }
  const agentFor = name => {
    const agent = agents.get(name);
    if (!agent) throw new Error(`No browser for "${name}". Run: open ${name}`);
    return agent;
  };
  async function view(agent) {
    await agent.page.waitForLoadState('domcontentloaded');
    // Let the click's re-render settle, so the snapshot shows its result.
    await agent.page.waitForTimeout(150);
    const errors = agent.errors.splice(0);
    let snapshot = await agent.page.ariaSnapshot({ mode: 'ai' });
    const refs = [...snapshot.matchAll(/\[ref=(\w+)\]/g)].map(match => match[1]);
    const visibility = await Promise.all(refs.map(ref => agent.page.getByRef(ref).evaluate(node => {
      const rect = node.getBoundingClientRect();
      let left = Math.max(0, rect.left), top = Math.max(0, rect.top), right = Math.min(innerWidth, rect.right), bottom = Math.min(innerHeight, rect.bottom);
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent), box = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { left = Math.max(left, box.left); right = Math.min(right, box.right); }
        if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
      }
      const seen = right > left && bottom > top ? (left <= rect.left && top <= rect.top && right >= rect.right && bottom >= rect.bottom ? 'visible' : 'partial') : 'offscreen';
      // The aria snapshot shows no text inside a rich-text (contenteditable) textbox, so agents thought typed notes were lost.
      return node.isContentEditable && node.getAttribute('role') === 'textbox' && node.innerText.trim() ? `${seen}] [content=${JSON.stringify(node.innerText.trim().slice(0, 300))}` : seen;
    }).catch(() => 'unknown')));
    refs.forEach((ref, index) => { snapshot = snapshot.replace(`[ref=${ref}]`, `[ref=${ref}] [viewport=${visibility[index]}]`); });
    return [`URL: ${agent.page.url().replace(baseURL, '')}`, `Title: ${await agent.page.title()}`,
      ...errors.map(error => '!! ' + error), snapshot].join('\n');
  }
  async function element(name, ref) {
    const agent = agentFor(name), target = agent.page.getByRef(String(ref).replace(/^ref=/, ''));
    if (!await target.count()) throw new Error(`${ref} is not on the page any more. Run snap ${name} and use a ref from it.`);
    return { agent, target };
  }
  const actions = {
    task: async ([name, operation, value, ...details]) => {
      const agent = agentFor(name);
      if (operation === 'begin') {
        if (agent.task) throw new Error('End the current task first.');
        if (!value || !details.length) throw new Error('Use task <agent> begin <id> <label>.');
        const task = { agent: name, id: value, label: details.join(' '), startURL: agent.page.url().replace(baseURL, ''), startViewport: agent.page.viewportSize(), startedAt: new Date().toISOString(), phase: 'find', totals: blankCounts(), phases: { find: blankCounts(), act: blankCounts() } };
        tasks.push(task); agent.task = task;
        return `Task ${value} started (phase find).`;
      }
      if (operation === 'end') {
        if (!agent.task || !value || !details.length) throw new Error('Use task <agent> end <status> <evidence> with an active task.');
        const task = agent.task;
        task.status = value; task.evidence = details.join(' '); task.endedAt = new Date().toISOString();
        task.wallMs = Date.parse(task.endedAt) - Date.parse(task.startedAt); agent.task = null;
        return JSON.stringify(task, null, 2);
      }
      throw new Error('Use task <agent> begin|end.');
    },
    phase: async ([name, phase]) => {
      const task = agentFor(name).task;
      if (!task || !['find', 'act'].includes(phase)) throw new Error('Use phase <agent> find|act with an active task.');
      task.phase = phase; return `Phase: ${phase}`;
    },
    metrics: async ([name = 'all']) => JSON.stringify(tasks.filter(task => name === 'all' || task.agent === name).map(task => ({ ...task, wallMs: task.wallMs ?? Date.now() - Date.parse(task.startedAt) })), null, 2),
    viewport: async ([name, width, height]) => {
      const agent = agentFor(name), size = { width: Number(width), height: Number(height) };
      if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width < 200 || size.height < 200 || size.width > 4000 || size.height > 4000) throw new Error('Viewport dimensions must be integers from 200 to 4000.');
      await agent.page.setViewportSize(size); return view(agent);
    },
    scroll: async ([name, direction, pixels = '600', ref]) => {
      const agent = agentFor(name), amount = Number(pixels);
      if (!['up', 'down', 'left', 'right'].includes(direction) || !Number.isFinite(amount) || amount <= 0 || amount > 10000) throw new Error('Use scroll <agent> up|down|left|right [pixels 1..10000] [ref].');
      if (ref) {
        const { target } = await element(name, ref), box = await target.boundingBox();
        if (!box) throw new Error('Scroll container is not visible.');
        await agent.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      } else { const size = agent.page.viewportSize(); await agent.page.mouse.move(size.width / 2, size.height / 2); }
      const signed = ['down', 'right'].includes(direction) ? amount : -amount;
      await agent.page.mouse.wheel(['left', 'right'].includes(direction) ? signed : 0, ['up', 'down'].includes(direction) ? signed : 0);
      return view(agent);
    },
    open: async ([name]) => view(await open(name)),
    snap: async ([name]) => view(agentFor(name)),
    click: async ([name, ref]) => { const { agent, target } = await element(name, ref); await target.click(); return view(agent); },
    fill: async ([name, ref, text = '']) => { const { agent, target } = await element(name, ref); await target.fill(text); return view(agent); },
    select: async ([name, ref, option]) => { const { agent, target } = await element(name, ref); await target.selectOption({ label: option }); return view(agent); },
    press: async ([name, key]) => { const agent = agentFor(name); await agent.page.keyboard.press(key); return view(agent); },
    goto: async ([name, target]) => { if (local(target).startsWith('/api/')) throw new Error('goto opens pages only; role agents use the UI like a real user.'); const agent = agentFor(name); await agent.page.goto(local(target)); return view(agent); },
    shot: async ([name, label = 'shot']) => {
      const file = path.join(runDir, `${name}-${label.replace(/[^\w-]/g, '_')}-${Date.now()}.png`);
      await agentFor(name).page.screenshot({ path: file });
      return file;
    },
    clock: async ([time]) => {
      const response = await fetch(`${baseURL}/api/ehr/simulation/clock`, time ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ now: time }) } : {});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      // Open pages show the old time until they reload; move the clock only between steps, when agents are idle.
      if (time) for (const agent of agents.values()) await agent.page.reload();
      return `EHR clock: ${data.now}${time ? ` (${agents.size} browsers reloaded)` : ''}`;
    },
    api: async ([name, target]) => {
      const route = local(target);
      if (!route.startsWith('/api/ehr/')) throw new Error('api reads /api/ehr/ paths only.');
      const response = await agentFor(name).context.request.get(route);
      if (!response.ok()) throw new Error(`HTTP ${response.status()}: ${await response.text()}`);
      return response.text();
    },
  };

  let stopping = false;
  async function stop() {
    if (stopping) return;
    stopping = true;
    // Started in the background from Git Bash, browser.close() can hang; Playwright kills Edge when this process exits anyway.
    await Promise.race([browser.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))]);
    if (server.exitCode === null) { const exited = once(server, 'exit'); server.kill(); await exited; }
    await rm(stateFile, { force: true });
    process.exit(0);
  }
  // Commands run one at a time: agents acting in parallel must not interleave half-finished actions.
  let queue = Promise.resolve();
  const control = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      queue = queue.then(async () => {
        const { command: name, args: params = [] } = JSON.parse(body || '{}');
        if (name === 'stop') { res.end('Stopped.'); setImmediate(stop); return; }
        const agent = agents.get(params[0]);
        const task = agent?.task;
        const phase = task?.phase;
        const isUI = !['task', 'phase', 'metrics', 'api', 'clock'].includes(name);
        const started = Date.now();
        let result, failure;
        if (agent) agent.scrollSource = name === 'scroll' ? 'explicit' : 'automatic';
        try {
          if (!actions[name]) throw new Error(`Unknown command "${name}".`);
          result = await actions[name](params);
        } catch (error) { failure = error; }
        // Wheel and browser auto-scroll events can arrive after the action resolves.
        if (agent && isUI) await agent.page.waitForTimeout(200).catch(() => {});
        if (agent) agent.scrollSource = 'automatic';
        const durationMs = Date.now() - started;
        if (task && isUI) {
          add(task, 'commands'); add(task, 'commandExecutionMs', durationMs);
          if (failure) add(task, 'failures');
          if (name === 'scroll') add(task, 'explicitScrollCommands');
          if (name === 'fill') add(task, 'inputs');
          if (name === 'select') add(task, 'selects');
          if (name === 'press') add(task, 'keypresses');
        }
        await appendFile(traceFile, JSON.stringify({ at: new Date().toISOString(), command: name, args: params, agent: agent ? params[0] : null, task: task?.id ?? agents.get(params[0])?.task?.id ?? null, phase, durationMs, ok: !failure, error: failure?.message.split('\n')[0] }) + '\n');
        await saveMetrics();
        if (failure) throw failure;
        res.end(result);
      }).catch(error => { res.statusCode = 400; res.end('Error: ' + error.message.split('\n')[0]); });
    });
  });
  control.listen(0, '127.0.0.1');
  await once(control, 'listening');
  await mkdir(path.dirname(stateFile), { recursive: true });
  await writeFile(stateFile, JSON.stringify({ control: control.address().port, baseURL, runDir, language, sourceRoot, pid: process.pid }));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
  process.stdout.write(`Simulation browser ready: EHR ${baseURL}, language ${language}, run folder ${runDir}\n`);
}

async function send(name, params) {
  const state = JSON.parse(await readFile(stateFile, 'utf8').catch(() => { throw new Error('No simulation browser is running. Start one: node scripts/sim-browser.mjs start'); }));
  const response = await fetch(`http://127.0.0.1:${state.control}/`, { method: 'POST', body: JSON.stringify({ command: name, args: params }) });
  const text = await response.text();
  return { ok: response.ok, text };
}

// Self-check: start, sign in as two agents through the UI in Estonian, act by ref, read the API, stop.
async function selftest() {
  const selftestDir = path.join(repository, '.local-data', 'sim-runs', 'selftest');
  let daemon;
  const start = async (resume = false) => {
    daemon = spawn(process.execPath, [fileURLToPath(import.meta.url), 'start', '--dir', selftestDir, ...(resume ? ['--resume'] : [])], { env: { ...process.env, SIM_BROWSER: 'selftest' }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    let output = '';
    daemon.stdout.on('data', chunk => { output += chunk; });
    for (let tries = 0; !output.includes('ready') && tries < 100 && daemon.exitCode === null; tries++) await new Promise(resolve => setTimeout(resolve, 200));
    assert.match(output, /ready/, 'The daemon starts');
  };
  const stop = async () => {
    if (!daemon || daemon.exitCode !== null) return;
    const exited = once(daemon, 'exit');
    await send('stop', []).catch(() => daemon.kill());
    await exited;
  };
  try {
    await start();
    const run = async (...params) => { const result = await send(params[0], params.slice(1)); assert.ok(result.ok, result.text); return result.text; };
    const ref = (snapshot, pattern) => { const line = snapshot.split('\n').find(item => pattern.test(item)); assert.ok(line, `No element matching ${pattern} in:\n${snapshot}`); return line.match(/\[ref=(\w+)\]/)[1]; };
    for (const [agent, account] of [['doctor', 'Andres Mägi'], ['lab', 'Labor']]) {
      let page = await run('open', agent);
      if (agent === 'doctor') {
        await run('task', agent, 'begin', 'selftest', 'Measure sign-in');
        page = await run('viewport', agent, '400', '300');
        assert.match(page, /\[viewport=offscreen\]/, 'Offscreen references are marked');
        page = await run('click', agent, ref(page, /button "Parool"/));
        page = await run('fill', agent, ref(page, /textbox/), 'test');
        page = await run('scroll', agent, 'down', '500');
        page = await run('scroll', agent, 'up', '500');
        page = await run('scroll', agent, 'right', '100');
        page = await run('scroll', agent, 'left', '100');
        await run('phase', agent, 'act');
        const failed = await send('click', [agent, 'e99999']);
        assert.ok(!failed.ok, 'A failed command is recorded');
      }
      page = await run('click', agent, ref(page, new RegExp(`button "[^"]*${account}`)));
      page = await run('click', agent, ref(page, /button "Logi sisse"/));
      assert.doesNotMatch(page, /^!!/m, 'No script errors after sign-in');
      if (agent === 'doctor') {
        const metrics = JSON.parse(await run('task', agent, 'end', 'pass', 'Signed in'));
        assert.ok(metrics.totals.clicks >= 2 && metrics.totals.inputs === 1, 'Trusted clicks and fill are measured');
        assert.ok(metrics.phases.find.explicitScrollCommands === 4 && metrics.phases.find.explicitScrollEvents > 0 && metrics.phases.find.explicitScrollPixels > 0, 'Vertical and horizontal scroll commands are measured in find phase');
        assert.ok(metrics.phases.act.clicks >= 2 && metrics.phases.act.failures === 1, 'Clicks and failures are attributed to act phase');
        assert.ok(metrics.wallMs >= metrics.totals.commandExecutionMs, 'Wall time and execution time are separate');
        assert.equal(JSON.parse(await readFile(path.join(selftestDir, 'metrics.json'), 'utf8'))[0].status, 'pass');
        assert.ok((await readFile(path.join(selftestDir, 'commands.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse).some(item => item.command === 'click' && !item.ok), 'Trace persists failures');
        await run('viewport', agent, '1440', '1000');
      }
    }
    const workspace = await run('api', 'doctor', '/api/ehr/workspace');
    assert.ok(Array.isArray(JSON.parse(workspace).records), 'The director can read the EHR as an agent, as plain JSON');
    assert.equal(local('C:/Program Files/Git/api/ehr/workspace'), '/api/ehr/workspace', 'Git Bash path conversion is undone');
    assert.equal(local('C:/Program Files/Git'), '/', 'Git Bash can open the workspace at the root');
    assert.equal(local('C:/Program Files/Git/portal/'), '/portal/', 'The patient portal uses a root-relative URL');
    assert.equal(local('/portal/'), '/portal/', 'Unconverted browser URLs are preserved');
    assert.match(await run('clock', '2026-12-04T14:00'), /2026-12-04T14:00:00\+02:00 \(2 browsers/, 'The clock moves forward');
    assert.match(await run('snap', 'doctor'), /4\. dets 2026, 14:00/, 'Pages show the moved clock');
    assert.equal(JSON.parse(await run('api', 'doctor', '/api/ehr/workspace')).now, '2026-12-04T14:00:00+02:00');
    assert.match((await send('clock', ['2026-12-04T09:00'])).text, /only moves forward/, 'The clock never goes back');
    const failure = await send('click', ['nobody', 'e1']);
    assert.ok(!failure.ok && /open nobody/.test(failure.text), 'An unknown agent gets a usable error');
    const started = Date.now(), stale = await send('click', ['doctor', 'e99999']);
    assert.ok(!stale.ok && /snap doctor/.test(stale.text) && Date.now() - started < 3000, 'A stale ref fails at once with a hint');
    const beforeRestart = JSON.parse(await run('metrics', 'doctor'));
    await stop();
    await start(true);
    assert.deepEqual(JSON.parse(await run('metrics', 'doctor')), beforeRestart, 'Resume retains completed task metrics');
    assert.match(await run('clock'), /2026-12-04T14:00:00\+02:00/, 'Resume retains the database clock');
    process.stdout.write('sim-browser self-check PASS\n');
  } finally {
    await stop();
    await rm(selftestDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (command === 'start') await startDaemon();
else if (command === 'selftest') await selftest();
else if (!command || command === 'help') process.stdout.write((await readFile(fileURLToPath(import.meta.url), 'utf8')).split('\nimport')[0].replace(/^\/\/ ?/gm, '') + '\n');
else if ((command === 'api' || command === 'stop' || (command === 'clock' && args[0])) && process.env.SIM_DIRECTOR !== '1') {
  // Role agents must work the UI like a real user: raw API reads and clock moves are the director's.
  process.stdout.write(`"${command}" is for the simulation director only.\n`);
  process.exitCode = 1;
} else {
  const result = await send(command, args).catch(error => ({ ok: false,
    text: error.message === 'fetch failed' ? 'The simulation browser stopped without cleaning up. Start it again: node scripts/sim-browser.mjs start' : error.message }));
  process.stdout.write(result.text + '\n');
  process.exitCode = result.ok ? 0 : 1;
}
