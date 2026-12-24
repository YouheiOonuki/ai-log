'use strict';
// ファイルを受けて作る画面の形（yorozu-plans DESIGN.md 4.2、Q-2575・D2194）: 面（1 行と主のボタン 1 つ）→ 選んだファイル → 見本 → 折りたたみの設定。選ぶ前は見本を出さない
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

for (const [f, rel, choose, save] of [['index.html', './', 'ファイルを選ぶ', '保存する'], ['en/index.html', '../', 'Choose zip or json', 'Download']]) {
  test('v3 の枠（ファイルを受けて作る）: ' + f, () => {
    const html = read(f);
    const at = ['<header class="v3-head">', '<main class="v3-make is-empty"', '<h1>', 'id="result-card"', '<p class="tm">', 'id="result"', 'id="result-sub"', 'class="btn-primary no-print" id="go">' + choose + '<', 'class="v3-set"', 'id="drop"', 'id="dl-one"', 'id="files"', 'v3-sample" id="sample"', 'id="preview"', 'class="v3-fold"', 'id="opt-out"', 'id="charts" hidden>', 'class="v3-rest"', '<footer class="v3-foot">'].map((s) => html.indexOf(s));
    assert.ok(at.every((n) => n > 0), at.join());
    assert.deepEqual(at, [...at].sort((a, b) => a - b));
    assert.equal(html.split('btn-primary').length - 1, 1);
    assert.match(html, /<section class="card v3-sample" id="sample"[^>]* hidden>/);
    assert.ok(html.includes('<b id="fixbar-do">' + save + '</b>'));
    assert.ok(html.indexOf(rel + 'skin-v3.css') > html.indexOf(rel + 'style.css'));
    assert.doesNotMatch(html, /app-header|app-main|app-footer/);
  });
}

let hasPw = true;
try { require.resolve('playwright'); } catch (e) { hasPw = false; }
test('本物の画面で、選ぶ → 1 行とボタンが替わる → 保存した物が 1 行と同じ', { skip: hasPw ? false : 'playwright が無い', timeout: 60000 }, async () => {
  const { chromium } = require('playwright'), http = require('node:http');
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' }); r.end(b); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch();
  try {
    const page = await (await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Tokyo' })).newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.route(/^https:/, (r) => r.abort());
    await page.goto('http://127.0.0.1:' + srv.address().port + '/');
    const face = (big, btn) => page.waitForFunction(([x, y]) => document.getElementById('result').textContent === x && document.getElementById('go').textContent === y, [big, btn]);
    const save = async (id) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)]); return [d.suggestedFilename(), fs.readFileSync(await d.path())]; };
    const choose = async (files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#go')]); await fc.setFiles(files); };
    const n = (buf) => buf.readUInt16LE(buf.length - 12);   // ZIP の末尾の記録のファイル数
    await face('会話ごとの Markdown に', 'ファイルを選ぶ');
    assert.equal(await page.isVisible('#sample'), false);
    // 読めないファイル: 理由を出し、ボタンは「ファイルを選ぶ」のまま
    await choose([{ name: 'memo.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
    await face('会話 0 件', 'ファイルを選ぶ');
    assert.match(await page.textContent('#notes'), /memo\.txt/);
    await choose([path.join(ROOT, 'tests/fixtures/ai-chat-md-export/chatgpt-conversations.json'), path.join(ROOT, 'tests/fixtures/ai-chat-md-export/claude-conversations.json')]);
    await face('会話 4 件', '保存する');
    assert.deepEqual(await page.locator('#files li').allTextContents(), ['chatgpt-conversations.json', 'claude-conversations.json']);
    await page.waitForFunction(() => document.getElementById('preview').textContent.startsWith('---'));
    const [n1, f1] = await save('#go');
    assert.match(n1, /^ai-log-\d{8}\.zip$/); assert.equal(n(f1), 4);
    await page.click('#opt-filter > summary'); await page.selectOption('#source', 'claude');
    await face('会話 2 / 4 件', '保存する');
    const [, f2] = await save('#go'); assert.equal(n(f2), 2);
    const [n3, f3] = await save('#dl-one'); assert.match(n3, /\.md$/); assert.ok(f3.length > 100);
    await page.fill('#q', 'zzzz'); await face('会話 0 / 4 件', '保存する');
    assert.equal(await page.isDisabled('#go'), true); assert.equal(await page.isVisible('#preview'), false);
    assert.deepEqual(errs, []);
  } finally { await b.close(); srv.close(); }
});
