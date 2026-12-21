'use strict';

const iconv = require('iconv-lite');

const ENCODINGS = [
  { id: 'utf8', name: 'UTF-8', label: 'utf-8', unit: 1, bom: 0 },
  { id: 'utf8-bom', name: 'UTF-8 BOM', label: 'utf-8', unit: 1, bom: 3 },
  { id: 'utf16le', name: 'UTF-16 LE', label: 'utf-16le', unit: 2, bom: 2 },
  { id: 'utf16be', name: 'UTF-16 BE', label: 'utf-16be', unit: 2, bom: 2 },
  { id: 'gb18030', name: 'GB18030', label: 'gb18030', unit: 1, bom: 0 },
  { id: 'big5', name: 'Big5', label: 'big5', unit: 1, bom: 0 },
  { id: 'shift_jis', name: 'Shift_JIS', label: 'shift_jis', unit: 1, bom: 0 },
  { id: 'windows-1252', name: 'Windows-1252', label: 'windows-1252', unit: 1, bom: 0 },
];

const ENCODING_MAP = new Map(ENCODINGS.map((e) => [e.id, e]));
const ICONV_MAP = {
  gb18030: 'gb18030',
  big5: 'big5',
  shift_jis: 'shift_jis',
  'windows-1252': 'windows-1252',
};

function getEncoding(id) {
  return ENCODING_MAP.get(id) || ENCODING_MAP.get('utf8');
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function tryDecodeUtf8Fatal(buf, truncated) {
  const dec = new TextDecoder('utf-8', { fatal: true });
  if (!truncated) {
    try {
      dec.decode(buf);
      return true;
    } catch {
      return false;
    }
  }
  for (let cut = 0; cut <= 3 && cut < buf.length; cut++) {
    try {
      dec.decode(buf.subarray(0, buf.length - cut));
      return true;
    } catch {
      // 继续尝试回退更多字节
    }
  }
  return false;
}

/**
 * 探测编码。sample 为文件前 64KiB；truncated 表示文件是否比 sample 更长。
 * 返回 { encoding, bomLength }。
 */
function detectEncoding(sample, truncated) {
  if (!sample || sample.length === 0) return { encoding: 'utf8', bomLength: 0 };

  if (sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) {
    return { encoding: 'utf8-bom', bomLength: 3 };
  }
  if (sample.length >= 2 && sample[0] === 0xff && sample[1] === 0xfe) {
    return { encoding: 'utf16le', bomLength: 2 };
  }
  if (sample.length >= 2 && sample[0] === 0xfe && sample[1] === 0xff) {
    return { encoding: 'utf16be', bomLength: 2 };
  }

  // 无 BOM 的 UTF-16 启发式：ASCII 字符会产生规律性的 0x00
  if (sample.length >= 16) {
    const evenLen = Math.floor(sample.length / 2) * 2;
    let evenZeros = 0;
    let oddZeros = 0;
    const pairs = evenLen / 2;
    for (let i = 0; i + 1 < evenLen; i += 2) {
      if (sample[i] === 0) evenZeros++;
      if (sample[i + 1] === 0) oddZeros++;
    }
    const evenRatio = evenZeros / pairs;
    const oddRatio = oddZeros / pairs;
    if (oddRatio > 0.35 && evenRatio < 0.05) return { encoding: 'utf16le', bomLength: 0 };
    if (evenRatio > 0.35 && oddRatio < 0.05) return { encoding: 'utf16be', bomLength: 0 };
  }

  if (tryDecodeUtf8Fatal(sample, truncated)) return { encoding: 'utf8', bomLength: 0 };

  // 非 UTF-8：尝试 GB18030 / Windows-1252
  let gbText = '';
  try {
    gbText = new TextDecoder('gb18030').decode(sample);
  } catch {
    gbText = '';
  }
  const gbBad = (gbText.match(/\uFFFD/g) || []).length;
  if (gbText.length > 0 && gbBad / gbText.length < 0.02) {
    return { encoding: 'gb18030', bomLength: 0 };
  }
  return { encoding: 'windows-1252', bomLength: 0 };
}

function hasBinaryNul(sample, encodingId) {
  const enc = getEncoding(encodingId);
  if (enc.unit === 2) return false; // UTF-16 正常文本含大量 0x00
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0x00) return true;
  }
  return false;
}

function decodeBuffer(buffer, encodingId) {
  const enc = getEncoding(encodingId);
  let start = 0;
  // 自动剥离对应编码的 BOM，避免 TextDecoder 与手动切 BOM 的差异
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) start = 3;
  else if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) start = 2;
  else if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) start = 2;
  const body = buffer.subarray(start);
  if (body.length === 0) return '';
  const dec = new TextDecoder(enc.label, { fatal: false, ignoreBOM: true });
  return dec.decode(body);
}

function decodeEolProbe(buffer, encodingId) {
  const text = decodeBuffer(buffer, encodingId);
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      if (i > 0 && text.charCodeAt(i - 1) === 13) crlf++;
      else lf++;
    }
  }
  return crlf > lf * 0.5 ? 'CRLF' : 'LF';
}

function encodeText(text, encodingId) {
  const enc = getEncoding(encodingId);
  switch (enc.id) {
    case 'utf8':
      return Buffer.from(text, 'utf8');
    case 'utf8-bom':
      return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
    case 'utf16le':
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
    case 'utf16be': {
      const le = Buffer.from(text, 'utf16le');
      const be = Buffer.allocUnsafe(le.length + 2);
      be[0] = 0xfe;
      be[1] = 0xff;
      for (let i = 0; i + 1 < le.length; i += 2) {
        be[i + 2] = le[i + 1];
        be[i + 3] = le[i];
      }
      return be;
    }
    default: {
      const name = ICONV_MAP[enc.id] || enc.id;
      return iconv.encode(text, name);
    }
  }
}

function toDiskNewlines(text, eol) {
  const lf = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return eol === 'CRLF' ? lf.replace(/\n/g, '\r\n') : lf;
}

function languageFromName(name) {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  const table = {
    txt: 'plaintext', text: 'plaintext', nfo: 'plaintext', me: 'plaintext',
    md: 'markdown', markdown: 'markdown', mdown: 'markdown', mkd: 'markdown',
    json: 'json', jsonl: 'json', geojson: 'json',
    jsonc: 'jsonc', json5: 'jsonc',
    xml: 'xml', xsd: 'xml', xsl: 'xml', svg: 'xml', plist: 'xml',
    html: 'html', htm: 'html',
    css: 'css', scss: 'css', less: 'css',
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'javascript', tsx: 'javascript',
    yaml: 'yaml', yml: 'yaml',
    csv: 'csv', tsv: 'tsv',
    ini: 'ini', cfg: 'ini', conf: 'ini', toml: 'ini', env: 'ini', properties: 'ini',
    sql: 'sql', py: 'python', pyw: 'python',
    log: 'log', out: 'log', trace: 'log',
    sh: 'shell', bash: 'shell', zsh: 'shell', ps1: 'shell', bat: 'shell', cmd: 'shell',
  };
  return table[ext] || 'plaintext';
}

module.exports = {
  ENCODINGS,
  getEncoding,
  normalizeNewlines,
  detectEncoding,
  hasBinaryNul,
  decodeBuffer,
  decodeEolProbe,
  encodeText,
  toDiskNewlines,
  languageFromName,
};