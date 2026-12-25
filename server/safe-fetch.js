// 선생님이 넣은 주소를 서버가 대신 열 때 쓰는 안전한 가져오기.
// 학교·클라우드 내부 주소(127.0.0.1, 192.168.x, 169.254.169.254 등)는 연결 직전에 막고, 이동(redirect)할 때마다 다시 검사한다.
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const zlib = require('zlib');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const v4 = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) v4.addSubnet(ip, bits, 'ipv4');
const v6 = new net.BlockList();
v6.addSubnet('2000::', 3, 'ipv6'); // 공인 주소 범위만 허용한다
const v6deny = new net.BlockList();
for (const [ip, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]) v6deny.addSubnet(ip, bits, 'ipv6');

function isPrivateAddress(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return v4.check(ip, 'ipv4');
  if (kind === 6) return !v6.check(ip, 'ipv6') || v6deny.check(ip, 'ipv6');
  return true;
}

function blocked() {
  const err = new Error('이 주소는 열 수 없어요. 인터넷에 공개된 주소만 쓸 수 있어요.');
  err.status = 422;
  return err;
}

// 이름을 주소로 바꾼 결과를 검사하고 바로 그 주소로만 연결한다 (검사 뒤 주소가 바뀌는 속임수 방지)
const guardedLookup = (isBlocked) => (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || list.some((a) => isBlocked(a.address))) return cb(blocked());
    return options.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
};

function requestOnce(url, { signal, isBlocked }) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isBlocked(host)) return reject(blocked());
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.get(url, {
      signal,
      lookup: guardedLookup(isBlocked),
      headers: {
        'user-agent': 'Mozilla/5.0 (BlockQuest-Edu material fetcher)',
        accept: 'text/html,application/json,text/plain,*/*;q=0.5',
        'accept-encoding': 'gzip, deflate, br',
        'accept-language': 'ko,en;q=0.5',
      },
    }, resolve);
    req.on('error', reject);
    return undefined;
  });
}

function readBody(res) {
  return new Promise((resolve, reject) => {
    const enc = String(res.headers['content-encoding'] || '').toLowerCase();
    const unzip = enc === 'gzip' || enc === 'x-gzip' ? zlib.createGunzip() : enc === 'deflate' ? zlib.createInflate() : enc === 'br' ? zlib.createBrotliDecompress() : null;
    const stream = unzip ? res.pipe(unzip) : res;
    const parts = [];
    let size = 0;
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        res.destroy();
        const err = new Error('페이지가 너무 커요. 필요한 글만 복사해서 붙여넣어 주세요.');
        err.status = 422;
        reject(err);
        return;
      }
      parts.push(chunk);
    });
    stream.on('end', () => resolve(Buffer.concat(parts)));
    stream.on('error', reject);
    res.on('error', reject);
  });
}

// 오래된 한국 누리집은 euc-kr이 많다: 머리말 → <meta charset> 순으로 글자표를 찾는다
function decodeBody(buffer, contentType) {
  const head = buffer.subarray(0, 4096).toString('latin1');
  const name = (/charset=["']?([\w-]+)/i.exec(contentType || '') || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  try {
    return new TextDecoder(name).decode(buffer);
  } catch {
    return buffer.toString('utf8');
  }
}

// 반환: {ok, status, text}. isBlocked는 시험에서만 바꾼다.
async function safeFetch(address, { timeoutMs = 15000, isBlocked = isPrivateAddress } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = new URL(address);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw blocked();
    if (url.username || url.password) throw blocked();
    const res = await requestOnce(url, { signal, isBlocked });
    const status = res.statusCode;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    const type = String(res.headers['content-type'] || '');
    const text = decodeBody(await readBody(res), type);
    return { ok: status >= 200 && status < 300, status, type, text };
  }
  throw new Error('이동이 너무 많은 주소예요.');
}

module.exports = { safeFetch, isPrivateAddress };
