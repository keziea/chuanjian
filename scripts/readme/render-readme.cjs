// 按平台把 README.template.md 渲染为 README.md（下载链接指向对应平台的发行版附件）。
// 用法：node scripts/readme/render-readme.cjs --platform github|gitee [--out 文件路径]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = `v${version}`;
const setupName = `Chuanjian-Setup-${version}.exe`;
const portableName = `Chuanjian-${version}-Portable.7z`;

const argv = process.argv.slice(2);
const getArg = (name, fallback = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const platform = getArg('--platform', 'gitee').toLowerCase();
const outPath = path.resolve(ROOT, getArg('--out', 'README.md'));

const PLATFORMS = {
  gitee: { name: 'Gitee', repo: 'https://gitee.com/azs_A/chuanjian' },
  github: { name: 'GitHub', repo: 'https://github.com/keziea/chuanjian' },
};
if (!PLATFORMS[platform]) throw new Error('--platform 只支持 github 或 gitee');
const p = PLATFORMS[platform];

function fileInfo(name) {
  const file = path.join(ROOT, 'release', name);
  if (!fs.existsSync(file)) throw new Error(`缺少发行文件：${file}`);
  const buf = fs.readFileSync(file);
  return {
    bytes: buf.length,
    size: `${(buf.length / 1024 / 1024).toFixed(1)} MB`,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
}

const setup = fileInfo(setupName);
const portable = fileInfo(portableName);
const tokens = {
  VERSION: version,
  PLATFORM: p.name,
  REPO_URL: p.repo,
  RELEASE_URL: `${p.repo}/releases/tag/${tag}`,
  SETUP_URL: `${p.repo}/releases/download/${tag}/${encodeURIComponent(setupName)}`,
  PORTABLE_URL: `${p.repo}/releases/download/${tag}/${encodeURIComponent(portableName)}`,
  SETUP_SIZE: setup.size,
  PORTABLE_SIZE: portable.size,
  SETUP_SHA256: setup.sha256,
  PORTABLE_SHA256: portable.sha256,
};

let md = fs.readFileSync(path.join(__dirname, 'README.template.md'), 'utf8');
md = md.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => {
  if (!(k in tokens)) throw new Error(`模板占位符未定义：${k}`);
  return tokens[k];
});
fs.writeFileSync(outPath, md, 'utf8');
console.log(`✓ ${path.relative(ROOT, outPath)}  (${platform}, ${Buffer.byteLength(md)} bytes)`);
console.log(`  installer ${setup.size} sha256=${setup.sha256.slice(0, 12)}…`);
console.log(`  portable  ${portable.size} sha256=${portable.sha256.slice(0, 12)}…`);