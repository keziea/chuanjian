// 生成 README 展示图（Banner + 双下载按钮）。用法：node scripts/readme/render-assets.cjs
// 依赖：Windows 自带 Microsoft Edge；版本号与文件大小从 package.json / release 自动读取。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'assets', 'readme');
fs.mkdirSync(OUT, { recursive: true });

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const setupName = `Chuanjian-Setup-${version}.exe`;
const portableName = `Chuanjian-${version}-Portable.7z`;
const fileSize = (name) => {
  const p = path.join(ROOT, 'release', name);
  const bytes = fs.existsSync(p) ? fs.statSync(p).size : 0;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};
const setupSize = fileSize(setupName);
const portableSize = fileSize(portableName);
const iconBase64 = fs.readFileSync(path.join(ROOT, 'public', 'icon.png')).toString('base64');

const EDGE_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];
const browser = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
if (!browser) throw new Error('未找到 Edge / Chrome，无法渲染 README 展示图');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cj-readme-'));
function render(name, width, height, html, transparent = false) {
  const htmlPath = path.join(TMP, `${name}.html`);
  const pngPath = path.join(OUT, `${name}.png`);
  fs.writeFileSync(htmlPath, html, 'utf8');
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--force-device-scale-factor=1', `--window-size=${width},${height}`,
    `--screenshot=${pngPath}`, `--virtual-time-budget=1500`,
  ];
  if (transparent) args.push('--default-background-color=00000000');
  args.push('file:///' + htmlPath.replace(/\\/g, '/'));
  execFileSync(browser, args, { stdio: 'ignore', timeout: 60000 });
  if (!fs.existsSync(pngPath)) throw new Error(`渲染失败：${name}`);
  console.log(`✓ ${name}.png  ${fs.statSync(pngPath).size} bytes`);
}

// ---------- Banner 1600×520 ----------
const waves = `
<svg class="waves" viewBox="0 0 760 520" fill="none" xmlns="http://www.w3.org/2000/svg">
  <path d="M40 120 C 150 60, 230 180, 350 118 S 560 56, 740 126" stroke="#B4552F" stroke-width="18" stroke-linecap="round" opacity=".10"/>
  <path d="M20 230 C 140 166, 240 292, 370 226 S 590 164, 770 238" stroke="#B4552F" stroke-width="18" stroke-linecap="round" opacity=".08"/>
  <path d="M60 340 C 170 282, 260 398, 390 336 S 600 280, 760 346" stroke="#B4552F" stroke-width="18" stroke-linecap="round" opacity=".06"/>
  <circle cx="660" cy="440" r="7" fill="#B4552F" opacity=".35"/>
  <rect x="690" y="432" width="16" height="16" rx="5" fill="#B4552F" opacity=".3"/>
</svg>`;

const bannerHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1600px;height:520px;overflow:hidden}
body{font-family:"Microsoft YaHei","Segoe UI",sans-serif;color:#3a2b20;position:relative;
  background:
    radial-gradient(900px 480px at 10% 6%, #fffdf8 0%, rgba(255,253,248,0) 62%),
    radial-gradient(760px 440px at 94% 96%, #efd7b8 0%, rgba(239,215,184,0) 66%),
    linear-gradient(135deg,#fbf5ea 0%,#f7ecd9 52%,#f1e0c9 100%);}
.waves{position:absolute;right:0;top:0;height:520px;width:760px}
.frame{position:absolute;inset:22px;border:1.5px solid rgba(180,85,47,.18);border-radius:36px;pointer-events:none}
.brand{position:absolute;left:92px;top:92px;display:flex;align-items:center;gap:44px}
.icon{width:198px;height:198px;border-radius:46px;box-shadow:0 24px 52px rgba(122,62,33,.24),0 4px 12px rgba(122,62,33,.12)}
.eyebrow{font-size:21px;letter-spacing:6px;color:#b4552f;font-weight:700}
h1{font-family:"SimSun","Songti SC",serif;font-size:140px;line-height:1.02;letter-spacing:10px;font-weight:700;margin-top:2px;color:#39281c;text-shadow:0 2px 0 rgba(255,255,255,.55)}
.sub{display:flex;align-items:center;gap:17px;margin-top:4px}
.en{font-family:"Segoe UI",sans-serif;font-size:23px;letter-spacing:9px;color:#9a6a4f;font-weight:600}
.dot{width:6px;height:6px;border-radius:50%;background:#c77b52;display:inline-block}
.slogan{font-family:"KaiTi","SimKai",serif;font-size:39px;color:#a94a27;letter-spacing:5px}
.stats{position:absolute;right:92px;top:84px;display:flex;flex-direction:column;gap:19px;width:438px}
.stat{display:flex;align-items:center;gap:20px;background:rgba(255,252,246,.74);border:1px solid rgba(180,85,47,.16);border-radius:26px;padding:18px 24px;box-shadow:0 12px 30px rgba(122,62,33,.08)}
.badge{width:76px;height:76px;flex:0 0 76px;border-radius:21px;background:linear-gradient(150deg,#c26238,#964022);color:#fff8ef;display:flex;align-items:center;justify-content:center;font-family:"KaiTi","SimKai",serif;font-size:43px;font-weight:700}
.stat .t{font-size:23px;font-weight:700;color:#3d2b1f;letter-spacing:.5px}
.stat .d{font-size:16px;color:#7c6352;margin-top:5px;line-height:1.35}
.foot{position:absolute;left:96px;bottom:50px;font-size:18px;color:#86695a;letter-spacing:2px;display:flex;gap:14px;align-items:center}
.tag{background:rgba(180,85,47,.12);color:#9c4322;padding:6px 17px;border-radius:999px;font-weight:700;font-size:16px;letter-spacing:1px}
</style></head><body>
${waves}
<div class="frame"></div>
<div class="brand">
  <img class="icon" src="data:image/png;base64,${iconBase64}" alt="">
  <div>
    <div class="eyebrow">WINDOWS 本地文本编辑器</div>
    <h1>川笺</h1>
    <div class="sub"><span class="en">CHUANJIAN</span><span class="dot"></span><span class="slogan">万卷如川，落笔从容</span></div>
  </div>
</div>
<div class="stats">
  <div class="stat"><div class="badge">快</div><div><div class="t">1 GiB 日志 · 15 ms 首屏</div><div class="d">不读全文进内存，滚到哪里读到哪里</div></div></div>
  <div class="stat"><div class="badge">稳</div><div><div class="t">165–240 Hz 帧预算级渲染</div><div class="d">只画可见行，滚动与输入不掉帧</div></div></div>
  <div class="stat"><div class="badge">雅</div><div><div class="t">六套护眼纸色</div><div class="d">暖笺 · 宣纸 · 雾青 · 樱霞 · 松墨 · 夜航</div></div></div>
</div>
<div class="foot"><span class="tag">v${version}</span> Windows 10 / 11 x64 <span class="dot"></span> 完全离线 <span class="dot"></span> 本地优先 <span class="dot"></span> MIT</div>
</body></html>`;
render('hero', 1600, 520, bannerHtml);

// ---------- 双下载按钮 760×210 ----------
function cardHtml(kind) {
  const isSetup = kind === 'setup';
  const c1 = isSetup ? '#c96134' : '#50796c';
  const c2 = isSetup ? '#aa4824' : '#3a5d52';
  const c3 = isSetup ? '#7f3119' : '#26443b';
  const eyebrow = isSetup ? '推荐 · 一键安装，自动创建快捷方式' : '绿色便携 · 解压即用，不写注册表';
  const title = isSetup ? '下载安装版' : '下载压缩包';
  const meta = isSetup ? `${setupName} · ${setupSize} · 可选安装目录` : `${portableName} · ${portableSize} · 免安装`;
  const format = isSetup ? 'EXE' : '7Z';
  const glyph = isSetup
    ? `<svg width="62" height="62" viewBox="0 0 64 64" fill="none" stroke="#FFF8EE" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="10" width="48" height="34" rx="6"/><path d="M20 54h24M32 20v16M25 29l7 7 7-7"/></svg>`
    : `<svg width="62" height="62" viewBox="0 0 64 64" fill="none" stroke="#F6FBF8" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M32 9l22 11v24L32 55 10 44V20L32 9z"/><path d="M10 20l22 11 22-11M32 31v24"/><path d="M21 14.5l22 11"/></svg>`;
  const arrow = `<svg width="34" height="34" viewBox="0 0 34 34" fill="none" stroke="#FFFDF8" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 17h18M19 9l8 8-8 8"/></svg>`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:760px;height:210px;overflow:hidden;background:transparent}
.card{position:relative;width:760px;height:210px;border-radius:32px;overflow:hidden;color:#FFF8EE;
  background:linear-gradient(132deg,${c1} 0%,${c2} 56%,${c3} 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.28), inset 0 -2px 0 rgba(0,0,0,.14);}
.card::before{content:"";position:absolute;right:-90px;top:-150px;width:360px;height:360px;border-radius:50%;background:rgba(255,255,255,.075)}
.card::after{content:"";position:absolute;right:36px;bottom:-170px;width:300px;height:300px;border-radius:50%;background:rgba(0,0,0,.10)}
.tile{position:absolute;left:38px;top:47px;width:116px;height:116px;border-radius:30px;background:rgba(255,255,255,.16);
  border:1px solid rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;box-shadow:0 10px 22px rgba(0,0,0,.12)}
.copy{position:absolute;left:178px;top:36px;right:120px}
.eyebrow{font-family:"Microsoft YaHei",sans-serif;font-size:19px;letter-spacing:1.6px;color:rgba(255,248,238,.82);font-weight:600}
.title{font-family:"Microsoft YaHei",sans-serif;font-size:47px;font-weight:800;letter-spacing:3px;line-height:1.2;margin-top:2px;color:#FFFBF4;text-shadow:0 2px 6px rgba(0,0,0,.16)}
.meta{font-family:"Microsoft YaHei",sans-serif;font-size:17.5px;color:rgba(255,248,238,.82);margin-top:7px;white-space:nowrap;letter-spacing:.2px}
.pill{position:absolute;right:36px;top:28px;font-family:"Segoe UI",sans-serif;font-size:15px;font-weight:800;letter-spacing:2px;
  padding:5px 14px;border-radius:999px;background:rgba(0,0,0,.16);border:1px solid rgba(255,255,255,.22);color:rgba(255,250,242,.92)}
.go{position:absolute;right:36px;top:73px;width:68px;height:68px;border-radius:50%;border:1.6px solid rgba(255,255,255,.4);
  background:rgba(255,255,255,.12);display:flex;align-items:center;justify-content:center}
</style></head><body>
<div class="card">
  <div class="tile">${glyph}</div>
  <div class="copy"><div class="eyebrow">${eyebrow}</div><div class="title">${title}</div><div class="meta">${meta}</div></div>
  <div class="pill">${format}</div>
  <div class="go">${arrow}</div>
</div>
</body></html>`;
}
render('download-setup', 760, 210, cardHtml('setup'), true);
render('download-portable', 760, 210, cardHtml('portable'), true);

fs.rmSync(TMP, { recursive: true, force: true });
console.log('README 展示图已生成到 docs/assets/readme/');