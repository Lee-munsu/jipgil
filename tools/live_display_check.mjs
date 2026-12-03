#!/usr/bin/env node
// 실거래 카드 화면 재현기 (MAP-DEV-003)
// index.html에 있는 실제 화면 함수 liveStats·liveRent를 그대로 꺼내, Worker 응답 JSON을 넣고
// 화면에 찍히는 글자(칸별 금액·건수·기간·출처 문구)를 뽑아요. 브라우저 없이 '응답 ↔ 화면'을 맞춰 보는 용도예요.
// index.html은 바꾸지 않아요(읽기만).
//
// 사용: node tools/live_display_check.mjs --stats <stats.json> [--rent <rent.json>] [--kind buy|jeonse|monthly]
//       [--index index.html] [--status 200]   (--status 502 등으로 오류 화면도 재현)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

export function extractFn(src, name) {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`index.html에서 ${name}을 찾지 못했어요`);
  let depth = 0, j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(i, k + 1);
  }
  throw new Error(`${name} 끝을 찾지 못했어요`);
}

const strip = (html) => html.replace(/<(br|\/p|\/div|\/h3|\/h4|\/li|\/summary)[^>]*>/g, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();

// 화면 함수를 가짜 DOM에서 돌려 최종 HTML을 받아요
export async function render({ indexSrc, kind = 'buy', body, status = 200, lawd = '11440', name = '마포구' }) {
  const box = { innerHTML: '' };
  const env = {
    $: (q) => (q === '#live' ? box : null),
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    regionName: () => name,
    mKind: () => kind,
    API: 'https://worker.example',
    EXT: '',
    fetch: async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }),
  };
  const code = `${extractFn(indexSrc, 'liveStats')}\n${extractFn(indexSrc, 'liveRent')}\nreturn liveStats;`;
  // eslint-disable-next-line no-new-func
  const liveStats = new Function(...Object.keys(env), code)(...Object.values(env));
  liveStats({ lawd, district: name });
  for (let i = 0; i < 20 && /불러오는 중/.test(box.innerHTML); i++) await new Promise((r) => setTimeout(r, 5));
  return { html: box.innerHTML, text: strip(box.innerHTML) };
}

// 화면 칸 → 응답 값 대조표
export function cells(html) {
  const out = [];
  const re = /<div class="gc"><b>([^<]*)<\/b><small>([^<]*)<\/small><\/div>/g;
  let m;
  while ((m = re.exec(html))) out.push({ shown: m[1], small: m[2] });
  return out;
}

async function main() {
  const a = process.argv.slice(2);
  const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const indexSrc = fs.readFileSync(path.resolve(opt('--index', path.join(ROOT, 'index.html'))), 'utf8');
  const status = parseInt(opt('--status', '200'), 10);
  const kinds = opt('--kind') ? [opt('--kind')] : ['buy', 'jeonse', 'monthly'];
  for (const kind of kinds) {
    const file = kind === 'buy' ? opt('--stats') : opt('--rent');
    if (!file) continue;
    const body = JSON.parse(fs.readFileSync(file, 'utf8'));
    const r = await render({ indexSrc, kind, body, status });
    console.log(`\n===== ${kind} (${path.basename(file)}, HTTP ${status}) =====\n${r.text}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
