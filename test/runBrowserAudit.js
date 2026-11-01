import { spawn } from 'node:child_process';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEBUG_PORT = 9333;
const DEV_PORT = 5199;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CDPClient {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.auditLogs = [];

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map((a) => a.value || a.description || JSON.stringify(a)).join(' ');
        this.auditLogs.push(text);
        if (text.includes('AUDIT') || text.includes('Meshes') || text.includes('Frustum') || text.includes('Materials')) {
          console.log('[BROWSER LOG]', text);
        }
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result ? res.result.value : null;
  }
}

async function connectCDP(targetUrl) {
  for (let i = 0; i < 20; i++) {
    try {
      const listRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const listData = await listRes.json();
      let target = listData.find((t) => t.type === 'page');
      if (!target) {
        const newRes = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
        target = await newRes.json();
      }

      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });

      const client = new CDPClient(ws);
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      await client.send('Console.enable');
      return client;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`Failed to connect to CDP on port ${DEBUG_PORT}`);
}

async function run() {
  const chromeProcess = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--window-size=1280,800',
      '--enable-webgl',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let devServer = null;
  try {
    await sleep(1500);
    devServer = spawn('npx', ['vite', '--port', String(DEV_PORT), '--host', '127.0.0.1'], {
      stdio: 'pipe',
    });

    const url = `http://127.0.0.1:${DEV_PORT}/?audit&debug`;
    // Wait for server
    let ready = false;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${DEV_PORT}`);
        if (res.ok) { ready = true; break; }
      } catch {
        // wait
      }
      await sleep(300);
    }
    if (!ready) throw new Error('Dev server failed to start');

    const client = await connectCDP(url);
    await client.send('Page.navigate', { url });
    await sleep(2000);

    // Click Enter 3D
    await client.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Enter 3D'));
        if (btn) btn.click();
      })()
    `);

    await sleep(3000);
    const auditData = await client.eval(`window.__auditResults`);
    console.log('AUDIT_DATA_START');
    console.log(JSON.stringify(auditData, null, 2));
    console.log('AUDIT_DATA_END');
    console.log('--- Audit Run Completed ---');
  } finally {
    if (devServer) devServer.kill();
    chromeProcess.kill();
  }
}

run().catch(console.error);
