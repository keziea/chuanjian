export interface Token { text: string; cls: string; }

interface Rule { re: RegExp; cls: string | ((m: RegExpExecArray, line: string) => string); }

const cache = new Map<string, Rule[]>();

function pushToken(out: Token[], text: string, cls: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.cls === cls) last.text += text;
  else out.push({ text, cls });
}

function runRules(line: string, rules: Rule[]): Token[] {
  const out: Token[] = [];
  const len = line.length;
  let pos = 0;
  let guard = 0;
  while (pos < len && guard++ < len * 4 + 64) {
    let matched = false;
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i];
      rule.re.lastIndex = pos;
      const m = rule.re.exec(line);
      if (m && m[0].length > 0) {
        const cls = typeof rule.cls === 'function' ? rule.cls(m, line) : rule.cls;
        pushToken(out, m[0], cls);
        pos = rule.re.lastIndex;
        matched = true;
        break;
      }
    }
    if (!matched) {
      pushToken(out, line[pos], '');
      pos++;
    }
  }
  return out;
}

// 小工具：sticky 正则
function R(source: string, flags = ''): RegExp {
  return new RegExp(source, 'y' + flags);
}

const WS: Rule = { re: R('[ \\t]+'), cls: '' };
const WORD_BOUNDARY_L = '(?<![A-Za-z0-9_$])';
const WORD_BOUNDARY_R = '(?![A-Za-z0-9_$])';

function keywordsRule(words: string[], cls = 'k'): Rule {
  return {
    re: R(WORD_BOUNDARY_L + '(?:' + words.join('|') + ')' + WORD_BOUNDARY_R),
    cls,
  };
}

function buildJsonc(): Rule[] {
  return [
    WS,
    { re: R('//.*'), cls: 'c' },
    { re: R('/\\*.*?(?:\\*/|$)'), cls: 'c' },
    {
      re: R('"(?:\\\\.|[^"\\\\])*"'),
      cls: (m: RegExpExecArray, line: string) => (/^\s*:/.test(line.slice(m.index + m[0].length)) ? 'k' : 's'),
    },
    { re: R('-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'), cls: 'n' },
    { re: R('\\b(?:true|false|null)\\b'), cls: 'l' },
    { re: R('[A-Za-z_$][\\w$]*'), cls: '' },
    { re: R('[^\\s"\\-\\dA-Za-z_$/]+'), cls: '' },
    { re: R('[\\s\\S]'), cls: '' },
  ];
}

function buildJs(): Rule[] {
  const kw = [
    'function', 'const', 'let', 'var', 'if', 'else', 'return', 'class', 'extends', 'import', 'export', 'default', 'from',
    'async', 'await', 'new', 'for', 'while', 'do', 'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'in', 'of',
    'switch', 'case', 'break', 'continue', 'yield', 'static', 'get', 'set', 'delete', 'void', 'with', 'debugger',
    'type', 'interface', 'enum', 'public', 'private', 'protected', 'readonly', 'implements', 'declare', 'namespace', 'abstract', 'as', 'satisfies',
  ];
  const lits = ['true', 'false', 'null', 'undefined', 'this', 'super', 'NaN', 'Infinity'];
  const rules: Rule[] = [WS];
  rules.push({ re: R('//.*'), cls: 'c' });
  rules.push({ re: R('/\\*.*?(?:\\*/|$)'), cls: 'c' });
  rules.push({ re: R('`(?:\\\\.|[^`\\\\])*`|"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\''), cls: 's' });
  rules.push({ re: R('0[xX][0-9a-fA-F]+|\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b'), cls: 'n' });
  rules.push(keywordsRule(kw, 'k'));
  rules.push(keywordsRule(lits, 'l'));
  rules.push({
    re: R('[A-Za-z_$][\\w$]*'),
    cls: (m, line) => {
      const after = line.slice(m.index + m[0].length);
      return /^\s*\(/.test(after) ? 'f' : '';
    },
  });
  rules.push({ re: R('[^\\s"\'`/\\dA-Za-z_$]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildHtml(): Rule[] {
  return [
    WS,
    { re: R('<!--.*?(?:-->|$)'), cls: 'c' },
    { re: R('<!\\[CDATA\\[.*?(?:\\]\\]>|$)'), cls: 'c' },
    { re: R('</?[A-Za-z][A-Za-z0-9:_-]*'), cls: 't' },
    { re: R('[A-Za-z_:][A-Za-z0-9:_.-]*(?=\\s*=)'), cls: 'k' },
    { re: R('"(?:[^"]*)"|\'(?:[^\']*)\''), cls: 's' },
    { re: R('&[A-Za-z#0-9]+;'), cls: 'l' },
    { re: R('\\??>|/>'), cls: 't' },
    { re: R('[^<&"\'\\s]+'), cls: '' },
    { re: R('[\\s\\S]'), cls: '' },
  ];
}

function buildCss(): Rule[] {
  const rules: Rule[] = [WS];
  rules.push({ re: R('/\\*.*?(?:\\*/|$)'), cls: 'c' });
  rules.push({ re: R('"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\''), cls: 's' });
  rules.push({ re: R('@[A-Za-z-]+'), cls: 't' });
  rules.push({ re: R('#[0-9a-fA-F]{3,8}\\b|\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\\b'), cls: 'n' });
  rules.push({
    re: R('[A-Za-z-][A-Za-z0-9-]*'),
    cls: (m, line) => /^\s*:/.test(line.slice(m.index + m[0].length)) ? 'k' : '',
  });
  rules.push({ re: R('[.#][A-Za-z_][\\w-]*|::?[a-z-]+'), cls: 't' });
  rules.push({ re: R('[{}:;,()\\[\\]*+>~=|^$]+'), cls: '' });
  rules.push({ re: R('[^\\s"\'/{}:;,()\\[\\]*+>~=|^$#@\\dA-Za-z.-]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildYaml(): Rule[] {
  const rules: Rule[] = [WS];
  rules.push({ re: R('#.*'), cls: 'c' });
  rules.push({ re: R('"(?:\\\\.|[^"\\\\])*"|\'(?:[^\']|\'\')*\''), cls: 's' });
  rules.push({ re: R('^---$|^\\.\\.\\.$'), cls: 't' });
  rules.push({ re: R('-[ \\t]+(?=[^\\s])'), cls: 't' });
  rules.push({ re: R('[A-Za-z0-9_.\\-/\\u4e00-\\u9fff]+(?=\\s*:)'), cls: 'k' });
  rules.push({ re: R('\\b(?:true|false|null|yes|no|on|off|~)\\b'), cls: 'l' });
  rules.push({ re: R('-?\\b\\d+(?:\\.\\d+)?\\b'), cls: 'n' });
  rules.push({ re: R('[^\\s#:"\'\\-]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildIni(): Rule[] {
  const rules: Rule[] = [WS];
  rules.push({ re: R('[#;].*'), cls: 'c' });
  rules.push({ re: R('\\[[^\\]]*\\]'), cls: 't' });
  rules.push({ re: R('"(?:\\\\.|[^"\\\\])*"|\'(?:[^\'])*\''), cls: 's' });
  rules.push({ re: R('[A-Za-z0-9_.-]+(?=\\s*=)'), cls: 'k' });
  rules.push({ re: R('\\b(?:true|false|null)\\b'), cls: 'l' });
  rules.push({ re: R('-?\\b\\d+(?:\\.\\d+)?\\b'), cls: 'n' });
  rules.push({ re: R('[A-Za-z0-9_./\\\\-]+'), cls: '' });
  rules.push({ re: R('[^\\s#;\\[\\]"\'=\\dA-Za-z_.-]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildSql(): Rule[] {
  const kw = [
    'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'FULL', 'CROSS', 'ON', 'INSERT', 'INTO', 'VALUES',
    'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'VIEW', 'INDEX', 'ALTER', 'DROP', 'TRUNCATE', 'GROUP', 'BY', 'ORDER', 'ASC',
    'DESC', 'LIMIT', 'OFFSET', 'AND', 'OR', 'NOT', 'IN', 'AS', 'HAVING', 'DISTINCT', 'UNION', 'ALL', 'LIKE', 'BETWEEN', 'IS',
    'NULL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXISTS', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT', 'UNIQUE',
    'CONSTRAINT', 'ADD', 'COLUMN', 'WITH', 'RECURSIVE', 'OVER', 'PARTITION', 'RETURNING', 'USING',
  ];
  const rules: Rule[] = [WS];
  rules.push({ re: R('--.*'), cls: 'c' });
  rules.push({ re: R('/\\*.*?(?:\\*/|$)'), cls: 'c' });
  rules.push({ re: R("'(?:''|[^'])*'|\"(?:\"\"|[^\"])*\""), cls: 's' });
  rules.push({ re: R(WORD_BOUNDARY_L + '(?:' + kw.join('|') + ')' + WORD_BOUNDARY_R, 'i'), cls: 'k' });
  rules.push({ re: R('\\b\\d+(?:\\.\\d+)?\\b'), cls: 'n' });
  rules.push({
    re: R('[A-Za-z_][\\w$]*'),
    cls: (m, line) => /^\s*\(/.test(line.slice(m.index + m[0].length)) && !kw.includes(m[0].toUpperCase()) ? 'f' : '',
  });
  rules.push({ re: R('[^\\s\'"\\-\\dA-Za-z_/]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildPython(): Rule[] {
  const kw = [
    'def', 'class', 'import', 'from', 'as', 'if', 'elif', 'else', 'for', 'while', 'return', 'yield', 'lambda', 'with', 'try',
    'except', 'finally', 'raise', 'pass', 'break', 'continue', 'and', 'or', 'not', 'in', 'is', 'async', 'await', 'global',
    'nonlocal', 'assert', 'del', 'match', 'case',
  ];
  const lits = ['None', 'True', 'False', 'self', 'cls'];
  const rules: Rule[] = [WS];
  rules.push({ re: R('#.*'), cls: 'c' });
  rules.push({ re: R('(?:[rRbBfFuU]{0,2})(?:"""(?:\\\\.|[^\\\\])*?"""|\'\'\'(?:\\\\.|[^\\\\])*?\'\'\'|"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\')'), cls: 's' });
  rules.push({ re: R('\\b(?:\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|0[xX][0-9a-fA-F]+)\\b'), cls: 'n' });
  rules.push(keywordsRule(kw, 'k'));
  rules.push(keywordsRule(lits, 'l'));
  rules.push({
    re: R('[A-Za-z_][\\w]*'),
    cls: (m, line) => (/^\s*\(/.test(line.slice(m.index + m[0].length)) ? 'f' : ''),
  });
  rules.push({ re: R('[^\\s#\'"\\dA-Za-z_]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildShell(): Rule[] {
  const kw = ['if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until', 'case', 'esac', 'function', 'return', 'echo', 'export', 'local', 'set', 'unset', 'source', 'cd', 'exit', 'param', 'function', 'begin', 'end', 'foreach'];
  const rules: Rule[] = [WS];
  rules.push({ re: R('#.*'), cls: 'c' });
  rules.push({ re: R('"(?:\\\\.|[^"\\\\])*"|\'[^\']*\''), cls: 's' });
  rules.push({ re: R('\\$\\{[^}]+\\}|\\$[A-Za-z_][\\w]*|\\$[0-9@*#?$!]'), cls: 't' });
  rules.push(keywordsRule(kw, 'k'));
  rules.push({ re: R('\\b\\d+(?:\\.\\d+)?\\b'), cls: 'n' });
  rules.push({ re: R('--?[A-Za-z][\\w-]*'), cls: 'l' });
  rules.push({ re: R('[A-Za-z_][\\w-]*'), cls: '' });
  rules.push({ re: R('[^\\s#\'"$\\dA-Za-z_-]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

function buildLog(): Rule[] {
  const rules: Rule[] = [WS];
  rules.push({ re: R('\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}(?:[.,]\\d+)?(?:Z|[+-]\\d{2}:?\\d{2})?'), cls: 'c' });
  rules.push({ re: R('\\b(?:ERROR|FATAL|CRITICAL|SEVERE)\\b'), cls: 'l' });
  rules.push({ re: R('\\b(?:WARN|WARNING)\\b'), cls: 'k' });
  rules.push({ re: R('\\b(?:INFO|NOTICE)\\b'), cls: 's' });
  rules.push({ re: R('\\b(?:DEBUG|TRACE)\\b'), cls: 'c' });
  rules.push({ re: R('"(?:\\\\.|[^"\\\\])*"|\'[^\']*\''), cls: 's' });
  rules.push({ re: R('\\b\\d{1,3}(?:\\.\\d{1,3}){3}(?::\\d+)?\\b|\\b\\d+(?:\\.\\d+)?\\b'), cls: 'n' });
  rules.push({ re: R('[\\w\\u4e00-\\u9fff-]+'), cls: '' });
  rules.push({ re: R('[^\\s"\'\\dA-Za-z_\\u4e00-\\u9fff-]+'), cls: '' });
  rules.push({ re: R('[\\s\\S]'), cls: '' });
  return rules;
}

const RULE_BUILDERS: Record<string, () => Rule[]> = {
  json: buildJsonc,
  jsonc: buildJsonc,
  javascript: buildJs,
  html: buildHtml,
  xml: buildHtml,
  css: buildCss,
  yaml: buildYaml,
  ini: buildIni,
  sql: buildSql,
  python: buildPython,
  shell: buildShell,
  log: buildLog,
};

function getRules(lang: string): Rule[] {
  let r = cache.get(lang);
  if (!r) {
    const builder = RULE_BUILDERS[lang];
    r = builder ? builder() : [];
    cache.set(lang, r);
  }
  return r;
}

function highlightMarkdown(line: string): Token[] {
  const out: Token[] = [];
  if (/^#{1,6}\s/.test(line)) {
    pushToken(out, line, 'k');
    return out;
  }
  if (/^\s*(```|~~~)/.test(line)) {
    pushToken(out, line, 'k');
    return out;
  }
  if (/^\s*>/.test(line)) {
    pushToken(out, line, 'c');
    return out;
  }
  if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
    pushToken(out, line, 'c');
    return out;
  }
  // 列表前缀
  const listM = /^(\s*(?:[-*+]|\d+\.)\s+)/.exec(line);
  let pos = 0;
  if (listM) {
    pushToken(out, listM[1], 't');
    pos = listM[1].length;
  }
  const rest = line.slice(pos);
  const rules: Rule[] = [
    { re: R('`[^`]*`'), cls: 's' },
    { re: R('\\!?\\[[^\\]]*\\]\\([^)]*\\)'), cls: 'l' },
    { re: R('\\*\\*[^*]+\\*\\*|__[^_]+__|\\*[^*\\n]+\\*|_[^_\\n]+_'), cls: 'l' },
    { re: R('https?:\\/\\/[^\\s)]+'), cls: 's' },
    { re: R('[^`*_\\[\\]!\\n]+'), cls: '' },
    { re: R('[\\s\\S]'), cls: '' },
  ];
  const tokens = runRules(rest, rules);
  for (const t of tokens) pushToken(out, t.text, t.cls);
  return out;
}

function highlightCsv(line: string, delimiter: string): Token[] {
  const out: Token[] = [];
  let fieldIndex = 0;
  let i = 0;
  let plainStart = 0;
  const flushPlain = (end: number) => {
    if (end > plainStart) pushToken(out, line.slice(plainStart, end), fieldIndex % 2 === 0 ? 'k' : '');
  };
  while (i < line.length) {
    if (line[i] === '"') {
      flushPlain(i);
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '"') {
          if (line[j + 1] === '"') j += 2;
          else { j++; break; }
        } else j++;
      }
      pushToken(out, line.slice(i, j), 's');
      i = j;
      plainStart = i;
    } else if (line[i] === delimiter) {
      flushPlain(i);
      pushToken(out, line[i], '');
      fieldIndex++;
      i++;
      plainStart = i;
    } else {
      i++;
    }
  }
  flushPlain(line.length);
  return out;
}

/**
 * 轻量行内高亮：仅对可见行/片段调用；返回原始文本 token（调用方负责 HTML 转义）。
 */
export function highlightSegment(text: string, language: string, _state?: unknown): Token[] {
  if (!text) return [];
  if (text.length > 20000) return [{ text, cls: '' }];
  if (language === 'plaintext' || language === 'tsv' && false) return [{ text, cls: '' }];
  try {
    if (language === 'markdown') return highlightMarkdown(text);
    if (language === 'csv') return highlightCsv(text, ',');
    if (language === 'tsv') return highlightCsv(text, '\t');
    const rules = getRules(language);
    if (!rules.length) return [{ text, cls: '' }];
    return runRules(text, rules);
  } catch {
    return [{ text, cls: '' }];
  }
}

export function tokensToPlain(tokens: Token[]): string {
  return tokens.map((t) => t.text).join('');
}