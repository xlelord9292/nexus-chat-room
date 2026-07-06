/**
 * smoke.mjs — a tiny end-to-end check of the live server.
 * Spins up two WebSocket clients, verifies identify + broadcast + matchmaking.
 * Run with the server already listening on :4003:  node test/smoke.mjs
 */
import WebSocket from 'ws';

const URL = 'ws://localhost:4003/ws';
const results = [];
const ok = (name, cond) => {
  results.push({ name, cond });
  console.log(`${cond ? '✅' : '❌'} ${name}`);
};

function client(name) {
  const ws = new WebSocket(URL, { origin: 'http://localhost:4003' });
  const seen = [];
  ws.on('message', (raw) => seen.push(JSON.parse(raw.toString())));
  const send = (t, d = {}) => ws.send(JSON.stringify({ t, d }));
  const waitFor = (type, ms = 2500) =>
    new Promise((res, rej) => {
      const found = seen.find((m) => m.t === type);
      if (found) return res(found);
      const start = Date.now();
      const iv = setInterval(() => {
        const f = seen.find((m) => m.t === type);
        if (f) { clearInterval(iv); res(f); }
        else if (Date.now() - start > ms) { clearInterval(iv); rej(new Error(`timeout ${type} for ${name}`)); }
      }, 25);
    });
  return { ws, seen, send, waitFor, name, open: new Promise((r) => ws.on('open', r)) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const a = client('A');
  const b = client('B');
  await Promise.all([a.open, b.open]);

  ok('A receives hello', !!(await a.waitFor('hello')));
  ok('B receives hello', !!(await b.waitFor('hello')));

  a.send('identify', { username: 'Alice' });
  b.send('identify', { username: 'Bob' });
  ok('A becomes ready', !!(await a.waitFor('ready')));
  ok('B becomes ready', !!(await b.waitFor('ready')));

  // Presence should reflect two users.
  const pres = await b.waitFor('presence');
  ok('presence >= 2 users', pres.d.count >= 2);

  // Global chat broadcast.
  a.send('chat', { text: 'hello world from alice' });
  const chat = await b.waitFor('chat');
  ok('B receives A chat message', chat && /alice/i.test(chat.d.user.name));

  // Matchmaking: both find, should match each other.
  a.send('room:find');
  b.send('room:find');
  const matchedA = await a.waitFor('room:matched');
  const matchedB = await b.waitFor('room:matched');
  ok('A matched with Bob', matchedA?.d?.partner?.name === 'Bob');
  ok('B matched with Alice', matchedB?.d?.partner?.name === 'Alice');

  // Room message relay.
  a.send('room:msg', { text: 'hi partner' });
  const rmsg = await b.waitFor('room:msg');
  ok('B receives room message', rmsg && rmsg.d.from === 'partner');

  // Skip should unmatch B.
  a.send('room:skip');
  ok('B notified partner left', !!(await b.waitFor('room:left')));

  a.ws.close();
  b.ws.close();
  await sleep(200);

  const failed = results.filter((r) => !r.cond);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('smoke test error:', err);
  process.exit(1);
});
