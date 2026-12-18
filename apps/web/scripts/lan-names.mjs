// Gives the site a name instead of numbers on the hotel wifi, for example http://hotelos.local
// - a small forwarder on port 80 (the port a browser uses when none is typed) sends each name to its site
// - macOS announces the names on the network (dns-sd), so no computer settings are changed
// Both stop when this process stops. The numbered addresses keep working.
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { spawn } from 'node:child_process';

function lanAddress() {
  const all = Object.entries(os.networkInterfaces())
    .flatMap(([nic, list]) => (list ?? []).map(a => ({ nic, ...a })))
    .filter(a => a.family === 'IPv4' && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address));
  return (all.find(a => a.nic === 'en0') ?? all[0])?.address;
}

export function startNames(sites, { listen = 80, log = console.log } = {}) {
  const portFor = host => (sites.find(s => s.host === String(host ?? '').split(':')[0].toLowerCase()) ?? sites[0]).port;

  const server = http.createServer((req, res) => {
    const up = http.request({ host: '127.0.0.1', port: portFor(req.headers.host), method: req.method, path: req.url, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('HotelOS is still starting. Refresh in a moment.'); });
    req.pipe(up);
  });
  server.on('upgrade', (req, socket, head) => {
    const up = net.connect(portFor(req.headers.host), '127.0.0.1', () => {
      const headers = req.rawHeaders.reduce((s, v, i) => s + v + (i % 2 ? '\r\n' : ': '), '');
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n`);
      up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
  });

  let announcers = [];
  let announced = '';
  let timer;
  const hush = () => { announcers.forEach(c => c.kill('SIGTERM')); announcers = []; };
  // The wifi can hand this computer a new address, so look again now and then
  const announce = () => {
    const ip = lanAddress() ?? '';
    if (ip === announced) return;
    announced = ip;
    hush();
    if (!ip) return log('No wifi address yet, so the names are not announced.');
    // Say a name works only once the network has accepted it: another device may already have it
    announcers = sites.map(s => {
      const url = `http://${s.host}${listen === 80 ? '' : ':' + listen}`;
      const child = spawn('/usr/bin/dns-sd', ['-P', s.host.replace(/\.local$/, ''), '_http._tcp', 'local', String(listen), s.host, ip], { stdio: ['ignore', 'pipe', 'ignore'] });
      let told = false;
      child.stdout.on('data', chunk => {
        const text = String(chunk);
        if (told) return;
        if (text.includes('Name in use')) { told = true; log(`${url} will NOT open: another device on this network already has that name. Choose another with HOTEL_SITE_NAME.`); }
        else if (text.includes(`record ${s.host}: Name now registered`)) { told = true; log(`${url}  →  ${s.label}`); }
      });
      child.on('error', e => log(`Could not announce ${s.host}: ${e.message}`));
      return child;
    });
  };

  server.on('error', e => log(e.code === 'EADDRINUSE'
    ? `Another program is using port ${listen}, so the names are off. The numbered addresses still work.`
    : `Names are off (${e.message}). The numbered addresses still work.`));
  server.listen(listen, () => {
    if (process.platform !== 'darwin') return log('Names are only announced on a Mac. The numbered addresses still work.');
    announce();
    timer = setInterval(announce, 15_000);
  });

  return () => { clearInterval(timer); hush(); server.close(); };
}
