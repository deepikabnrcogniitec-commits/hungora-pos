#!/usr/bin/env node
/**
 * H-smart Serve print bridge.
 * Runs on a PC inside the restaurant when the server is hosted elsewhere and
 * cannot reach the printers itself. It asks the server for waiting tickets and
 * sends them to the printer over the local network. Needs Node 20 or newer; no packages.
 *
 *   SERVER_URL=https://pos.example.com BRIDGE_TOKEN=xxxx node bridge.js
 */
const net = require('net');

const server = (process.env.SERVER_URL || '').replace(/\/$/, '');
const token = process.env.BRIDGE_TOKEN;
if (!server || !token) {
  console.error('Set SERVER_URL and BRIDGE_TOKEN. Create the key in Settings > Printers.');
  process.exit(1);
}
const headers = { 'x-bridge-token': token, 'Content-Type': 'application/json' };
const stamp = () => new Date().toLocaleTimeString();
const isPrivate = (h) => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) && net.isIPv4(h);

const send = ({ host, port }, data) => new Promise((resolve, reject) => {
  if (!isPrivate(host || '')) return reject(new Error(`Not a local printer address: ${host}`));
  const s = net.createConnection({ host, port, timeout: 8000 });
  s.on('connect', () => s.end(data));
  s.on('close', (bad) => (bad ? null : resolve()));
  s.on('timeout', () => s.destroy(new Error('The printer did not answer')));
  s.on('error', reject);
  return undefined;
});

let online = null;
const tick = async () => {
  try {
    const res = await fetch(`${server}/api/print/bridge/jobs`, { headers, signal: AbortSignal.timeout(15000) });
    if (res.status === 401) throw new Error('The bridge key was refused. Create a new one in Settings > Printers.');
    if (!res.ok) throw new Error(`Server answered ${res.status}`);
    if (online !== true) console.log(`[${stamp()}] Connected to ${server}`);
    online = true;
    for (const job of await res.json()) {
      let error = '';
      try { await send(job.printer || {}, Buffer.from(job.payload, 'base64')); } catch (e) { error = e.message; }
      console.log(`[${stamp()}] ${job.title}: ${error || 'printed'}`);
      await fetch(`${server}/api/print/bridge/jobs/${job.id}`, { method: 'POST', headers, body: JSON.stringify({ ok: !error, error }), signal: AbortSignal.timeout(15000) });
    }
  } catch (e) {
    if (online !== false) console.error(`[${stamp()}] ${e.message}. Trying again...`);
    online = false;
  }
  setTimeout(tick, online ? 2000 : 8000);
};
tick();
