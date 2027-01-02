// 수업 자료(PPT/PDF/Excel/DOCX/HWPX/텍스트/URL/유튜브)에서 퀴즈 생성용 텍스트를 뽑아낸다.
const path = require('path');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const pdfParse = require('pdf-parse');
const { safeFetch } = require('./safe-fetch');

const MAX_TEXT_CHARS = 60000; // AI 프롬프트에 넣을 최대 길이

// 422: 자료 내용 문제(사용자가 자료를 바꿔야 함), 502: 외부 페이지 연결 실패
function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function clamp(text) {
  const cleaned = String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > MAX_TEXT_CHARS ? cleaned.slice(0, MAX_TEXT_CHARS) : cleaned;
}

const codePoint = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
function decodeXmlEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => codePoint(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => codePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

// ---------- 압축 파일(PPTX·DOCX·HWPX·XLSX) ----------
// 작은 파일이 풀면 수십 GB가 되는 '압축 폭탄'으로 서버가 멈추지 않게, 읽을 항목의 크기를 먼저 재고 풀면서도 센다.
const MAX_UNZIPPED = 100 * 1024 * 1024;
const MAX_SHEET_UNZIPPED = 40 * 1024 * 1024; // 표는 읽을 때 메모리를 몇 배로 쓴다
const MAX_ENTRIES = 2000;
const tooBig = () => fail(422, '파일 안의 내용이 너무 커요. 필요한 쪽만 남겨 다시 저장하거나, 글을 복사해 붙여넣어 주세요.');

async function openZip(buffer, wanted, limit = MAX_UNZIPPED) {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ENTRIES) throw tooBig();
  const names = entries.filter((f) => !f.dir && wanted(f.name)).map((f) => f.name);
  const declared = names.reduce((t, n) => t + ((zip.files[n]._data && zip.files[n]._data.uncompressedSize) || 0), 0);
  if (declared > limit) throw tooBig();
  let left = limit; // 적힌 크기는 거짓일 수 있어 실제로 풀린 양을 센다
  const read = (name) => new Promise((resolve, reject) => {
    const chunks = [];
    const stream = zip.files[name].nodeStream();
    stream.on('data', (c) => {
      left -= c.length;
      if (left < 0) { chunks.length = 0; stream.destroy(); reject(tooBig()); return; }
      chunks.push(c);
    });
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/^\ufeff/, '')));
    stream.on('error', reject);
  });
  return { names, read };
}
const byNumber = (a, b) => Number(a.match(/(\d+)\.xml$/i)[1]) - Number(b.match(/(\d+)\.xml$/i)[1]);

// 문서 XML에서 글자(<…:t>)를 문단(<…:p>)마다 한 줄로 모은다. 한 문단이 글꼴·언어별로 잘게 나뉘어 있어도 이어 붙인다.
function xmlToLines(xml) {
  let out = '', inText = false;
  for (const m of xml.matchAll(/<(\/?)(?:[\w-]+:)?([\w-]+)(?=[\s/>])([^<>]*)>|[^<]+/g)) {
    const [raw, close, tag, rest] = m;
    if (tag === undefined) { if (inText) out += decodeXmlEntities(raw); }
    else if (tag === 'p') out += '\n';
    else if (tag === 't') inText = !close && !rest.endsWith('/');
    else if (!close && /^(?:br|tab|lineBreak)$/.test(tag)) out += ' ';
  }
  return out.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

async function extractPptx(buffer) {
  const { names, read } = await openZip(buffer, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const parts = [];
  for (const name of names.sort(byNumber)) {
    const text = xmlToLines(await read(name));
    if (text) parts.push(`[슬라이드 ${name.match(/slide(\d+)\.xml/)[1]}]\n${text}`);
  }
  return parts.join('\n\n');
}

async function extractDocx(buffer) {
  const { names, read } = await openZip(buffer, (n) => n === 'word/document.xml');
  return names.length ? xmlToLines(await read(names[0])) : '';
}

// 한글(HWPX): zip 안의 Contents/section0.xml, section1.xml …을 차례로 읽는다
async function extractHwpx(buffer) {
  const MANIFEST = 'META-INF/manifest.xml', PREVIEW = 'Preview/PrvText.txt';
  const isSection = (n) => /^Contents\/section\d+\.xml$/i.test(n);
  const { names, read } = await openZip(buffer, (n) => n === MANIFEST || n === PREVIEW || isSection(n));
  if (names.includes(MANIFEST) && /encryption-data/i.test(await read(MANIFEST))) throw new Error('암호가 걸린 HWPX');
  const parts = [];
  for (const name of names.filter(isSection).sort(byNumber)) parts.push(xmlToLines(await read(name)));
  return parts.filter(Boolean).join('\n\n') || (names.includes(PREVIEW) ? read(PREVIEW) : '');
}

// 표를 원시 CSV가 아니라 "머리글: 값" 서술형 문장으로 바꿔서
// AI/휴리스틱 생성기가 자연스러운 문항을 만들 수 있게 한다.
function sheetToProse(ws) {
  if (!ws['!ref']) return '';
  // 서식만 끝까지 칠해 둔 표(1,048,576줄)를 빈칸까지 세지 않게 한다
  const range = XLSX.utils.decode_range(ws['!ref']);
  range.e.r = Math.min(range.e.r, range.s.r + 4999);
  range.e.c = Math.min(range.e.c, range.s.c + 99);
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', range })
    .map((r) => r.map((c) => String(c).trim()))
    .filter((r) => r.some(Boolean));
  if (!rows.length) return '';
  const header = rows[0];
  const looksLikeHeader =
    rows.length >= 2 && header.filter(Boolean).length >= 2 && header.every((c) => !c || !/^\d+([.,]\d+)?$/.test(c));
  if (!looksLikeHeader) {
    return rows.map((r) => r.filter(Boolean).join(' ')).join('\n');
  }
  const lines = [];
  for (const row of rows.slice(1)) {
    const subject = row[0];
    const rest = header
      .slice(1)
      .map((h, i) => (row[i + 1] ? `${h || '항목'}: ${row[i + 1]}` : ''))
      .filter(Boolean)
      .join(' / ');
    if (subject && rest) lines.push(`${header[0]} '${subject}' — ${rest}`);
    else if (subject || rest) lines.push(subject || rest);
  }
  return lines.join('\n');
}

// 텍스트 계열 파일 인코딩 처리: BOM → UTF-8 → EUC-KR(한국 엑셀 CSV 기본값) 순으로 시도
function decodeTextBuffer(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  const utf8 = buffer.toString('utf8');
  if (!utf8.includes('�')) return utf8;
  try {
    return new TextDecoder('euc-kr').decode(buffer);
  } catch {
    return utf8;
  }
}

function extractSpreadsheet(buffer, isCsv) {
  const wb = isCsv
    ? XLSX.read(decodeTextBuffer(buffer), { type: 'string' })
    : XLSX.read(buffer, { type: 'buffer' });
  const parts = [];
  for (const sheetName of wb.SheetNames) {
    const prose = sheetToProse(wb.Sheets[sheetName]).trim();
    if (prose) parts.push(`[시트: ${sheetName}]\n${prose}`);
  }
  return parts.join('\n\n');
}

const BROKEN = '파일이 손상되었거나 암호가 걸려 있어요. PDF로 다시 저장해 올려 주세요.';
// 바로 읽을 수 없는 옛 형식은 어떻게 저장하면 되는지 알려 준다
const RESAVE = {
  '.hwp': '한글(HWP) 파일은 바로 읽을 수 없어요. 한글에서 PDF 또는 HWPX로 저장해 올려 주세요.',
  '.ppt': '옛 파워포인트(PPT) 파일은 바로 읽을 수 없어요. PPTX 또는 PDF로 저장해 올려 주세요.',
  '.doc': '옛 워드(DOC) 파일은 바로 읽을 수 없어요. DOCX 또는 PDF로 저장해 올려 주세요.',
};

async function parsePdf(buffer) {
  const parsed = await pdfParse(buffer);
  // 인쇄 줄바꿈으로 잘린 긴 문장을 이어 붙인다 (짧은 제목 줄은 병합하지 않음)
  const lines = parsed.text.split('\n');
  return lines.map((line, i) => {
    const l = line.trimEnd(), next = lines[i + 1];
    return next === undefined ? line : l.length > 25 && /[가-힣]$/.test(l) && /^[가-힣]/.test(next) ? l : `${line}\n`;
  }).join('');
}
const isZip = (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b;
const isOle = (b) => b.length > 3 && b[0] === 0xd0 && b[1] === 0xcf;
// 표 읽기 도구(XLSX)는 압축을 스스로 풀므로 먼저 전체를 풀어 보며 크기를 잰다 (그림까지 모두 풀기 때문에 다 센다)
async function extractWorkbook(buffer) {
  if (isZip(buffer)) {
    const { names, read } = await openZip(buffer, () => true, MAX_SHEET_UNZIPPED);
    for (const n of names) await read(n);
  }
  return extractSpreadsheet(buffer, false);
}
const PARSERS = {
  '.pdf': parsePdf,
  '.pptx': extractPptx,
  '.docx': extractDocx,
  '.hwpx': extractHwpx,
  // 표 형식은 깨져도 글자로 읽어 버리므로 파일 머리를 먼저 확인한다
  '.xlsx': (b) => { if (!isZip(b)) throw new Error('xlsx가 아닌 파일'); return extractWorkbook(b); },
  '.xls': (b) => { if (!isZip(b) && !isOle(b) && b.includes(0)) throw new Error('xls가 아닌 파일'); return extractWorkbook(b); },
  '.csv': (b) => extractSpreadsheet(b, true),
  '.txt': decodeTextBuffer,
  '.md': decodeTextBuffer,
};

async function extractFromFile(buffer, originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (RESAVE[ext]) throw fail(422, RESAVE[ext]);
  if (!PARSERS[ext]) {
    throw fail(422, `지원하지 않는 파일 형식입니다: ${ext || '(확장자 없음)'} — PDF, PPTX, HWPX, DOCX, XLSX, CSV, TXT를 사용해 주세요.`);
  }
  let text;
  try {
    text = clamp(await PARSERS[ext](buffer));
  } catch (err) {
    if (err && err.status) throw err; // 까닭을 아는 오류(너무 큰 파일)
    console.error(`[extract] ${ext} 읽기 실패:`, err && err.message);
    throw fail(422, BROKEN);
  }
  if (!text) throw fail(422, '파일에서 글자를 찾지 못했어요. 사진으로만 된 자료라면 내용을 복사해 붙여넣어 주세요.');
  return { text, kind: ext.slice(1), title: path.basename(originalName, path.extname(originalName)) };
}

// 진짜 유튜브 주소일 때만 영상 번호를 꺼낸다 (주소 끝에 youtu.be를 덧붙인 다른 사이트에 속지 않게)
function parseYoutubeId(address) {
  let u;
  try { u = new URL(address); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? u.pathname.slice(1).split('/')[0]
    : host !== 'youtube.com' ? null
      : u.pathname === '/watch' ? u.searchParams.get('v')
        : (u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/) || [])[1];
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

async function extractYoutube(id) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const parts = [];
  let title = '유튜브 영상';
  try {
    const oembedRes = await safeFetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
    if (oembedRes.ok) {
      const meta = JSON.parse(oembedRes.text);
      title = meta.title || title;
      parts.push(`영상 제목: ${meta.title}`, `채널: ${meta.author_name}`);
    }
  } catch { /* oEmbed 실패 시 페이지 파싱으로 넘어간다 */ }
  try {
    const { text: html } = await safeFetch(url);
    const descMatch = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
    if (descMatch) {
      const desc = JSON.parse(`"${descMatch[1]}"`);
      if (desc.trim()) parts.push(`영상 설명:\n${desc}`);
    }
    const kwMatch = html.match(/"keywords":\[((?:"[^"]*",?)+)\]/);
    if (kwMatch) parts.push(`키워드: ${kwMatch[1].replace(/"/g, '')}`);
  } catch { /* 설명 추출은 선택 사항 */ }
  if (!parts.length) {
    throw fail(502, '유튜브 영상 정보를 가져오지 못했습니다. 영상 내용을 텍스트로 붙여넣어 주세요.');
  }
  parts.push('\n(참고: 자막 전문이 아닌 영상 메타데이터 기반입니다. 더 정확한 퀴즈를 원하면 스크립트를 직접 붙여넣어 주세요.)');
  return { text: clamp(parts.join('\n')), kind: 'youtube', title };
}

// 웹 페이지는 믿을 수 없는 글이라, 닫히지 않은 태그가 수만 개 있어도 한 번만 훑도록 정규식 대신 indexOf를 쓴다.
const MAX_HTML = 1500000;
const asciiLower = (s) => s.replace(/[A-Z]+/g, (c) => c.toLowerCase()); // 글자 수가 달라지지 않게 영문만
// <name …>…</name> 의 자리. 없으면 null
function findBlock(low, name, from = 0) {
  for (let start = low.indexOf(`<${name}`, from); start >= 0; start = low.indexOf(`<${name}`, start + 1)) {
    if (/[a-z0-9-]/.test(low[start + name.length + 1] || '')) continue; // <header>를 찾는데 <headerbar>
    const close = low.indexOf(`</${name}`, start);
    if (close < 0) return null;
    const end = low.indexOf('>', close);
    return { start, close, end: end < 0 ? low.length : end + 1 };
  }
  return null;
}
function dropBlocks(html, name) {
  const low = asciiLower(html);
  let out = '', at = 0;
  for (let b = findBlock(low, name); b; b = findBlock(low, name, at)) { out += `${html.slice(at, b.start)} `; at = b.end; }
  return out + html.slice(at);
}
function dropComments(html) {
  let out = '', at = 0;
  for (;;) {
    const start = html.indexOf('<!--', at), end = start < 0 ? -1 : html.indexOf('-->', start + 4);
    if (end < 0) return out + html.slice(at);
    out += `${html.slice(at, start)} `; at = end + 3;
  }
}
function htmlTitle(html) {
  const b = findBlock(asciiLower(html), 'title');
  const from = b ? html.indexOf('>', b.start) + 1 : 0;
  return b && from <= b.close ? decodeXmlEntities(html.slice(from, b.close)).trim().slice(0, 80) : '';
}
function htmlToText(html) {
  let s = dropComments(['script', 'style'].reduce(dropBlocks, html));
  s = ['nav', 'header', 'footer', 'aside'].reduce(dropBlocks, s);
  // 본문 영역이 있으면 우선 사용
  const low = asciiLower(s);
  const body = findBlock(low, 'article') || findBlock(low, 'main');
  if (body) s = s.slice(body.start, body.end);
  s = s
    .replace(/<(?:br\s*\/?|\/p|\/div|\/h[1-6]|\/li|\/tr)>/gi, '\n')
    .replace(/<[^<>]+>/g, ' ');
  return decodeXmlEntities(s).replace(/\u00a0/g, ' ');
}

// options는 시험에서만 쓴다 (safeFetch 참고)
async function extractFromUrl(url, options) {
  const trimmed = String(url || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) throw fail(422, 'http:// 또는 https:// 로 시작하는 주소를 입력해 주세요.');
  const videoId = parseYoutubeId(trimmed);
  if (videoId) return extractYoutube(videoId);
  let res;
  try {
    res = await safeFetch(trimmed, options);
  } catch (err) {
    if (err.status) throw err; // 막은 주소·너무 큰 페이지
    throw fail(502, '페이지에 연결하지 못했습니다. 주소를 확인하거나 잠시 후 다시 시도해 주세요.');
  }
  if (!res.ok) throw fail(502, `페이지를 불러오지 못했습니다 (HTTP ${res.status}).`);
  if (/^(application\/pdf|image|audio|video)/i.test(res.type)) throw fail(422, '이 주소는 글이 아니라 파일이에요. 내려받아서 파일로 올려 주세요.');
  const html = res.text.slice(0, MAX_HTML);
  const text = clamp(htmlToText(html));
  if (text.length < 100) {
    throw fail(422, '페이지에서 충분한 본문을 추출하지 못했습니다. 기사 내용을 직접 붙여넣어 주세요.');
  }
  return {
    text,
    kind: 'article',
    title: htmlTitle(html) || '웹 문서',
  };
}

function extractFromText(raw, title) {
  const text = clamp(raw);
  if (text.length < 30) throw fail(422, '퀴즈를 만들기에는 내용이 너무 짧습니다. 30자 이상 입력해 주세요.');
  return { text, kind: 'text', title: title || '붙여넣은 자료' };
}

module.exports = { extractFromFile, extractFromUrl, extractFromText, htmlToText, MAX_TEXT_CHARS };
