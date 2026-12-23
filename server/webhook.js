/* Posts notifications to an address a member chose. */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const inside = new net.BlockList();
for (const [ip, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) inside.addSubnet(ip, n); // prettier-ignore
for (const [ip, n] of [['::', 127], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) inside.addSubnet(ip, n, 'ipv6'); // prettier-ignore
export const isInside = ip => inside.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

/* Resolves when the address answers 2xx. Unless `lan` is set, refuses addresses on the server's own network, checked on
   the address that is really connected to. Redirects are not followed. */
export function post(address, body, { lan = false } = {}) {
  return new Promise((resolve, reject) => {
    const no = () => new Error('Only the owner can use an address on a private network');
    const u = new URL(address);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (!lan && net.isIP(host) && isInside(host)) return reject(no());
    const lookup = (name, o, cb) =>
      dns.lookup(name, { ...o, all: true }, (e, list) => {
        if (e) return cb(e);
        if (!lan && list.some(a => isInside(a.address))) return cb(no());
        if (o.all) cb(null, list);
        else cb(null, list[0].address, list[0].family);
      });
    const data = JSON.stringify(body);
    const req = (u.protocol === 'https:' ? https : http).request(
      u,
      {
        method: 'POST',
        lookup,
        signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
      },
      res => {
        res.destroy();
        if (res.statusCode >= 200 && res.statusCode < 300) resolve();
        else reject(new Error(`The address answered ${res.statusCode}`));
      },
    );
    req.on('error', e => reject(e.name === 'AbortError' || e.name === 'TimeoutError' ? new Error('The address did not answer in time') : e));
    req.end(data);
  });
}

/* `text` is what Slack and Mattermost show, `content` is what Discord shows. */
export function message(lines, items) {
  // Another member's words must not ping a whole channel.
  const text = lines.join('\n').replace(/<!/g, '< !');
  return { text, content: text.slice(0, 2000), allowed_mentions: { parse: [] }, items };
}
