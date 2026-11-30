// index.html 본문 스크립트의 '최상위 이름'(함수·const·let·var·class)을 의존성 없이 뽑아요. (CT-017 6번 S1 준비, INT)
// 1단계: 문자열·템플릿 글자·정규식·주석 내용을 공백으로 지운 '가린 코드'를 만들어요(템플릿 안 ${식}은 코드로 남김).
// 2단계: 가린 코드에서 중괄호 깊이로 최상위 선언을 찾아요. 본문이 `{ ... }` 한 블록이면 깊이 1이 최상위예요.
// TypeScript 파서 결과와 main·#4·#5·#6·#16·#20·#21·시험 병합본 8가지에서 똑같이 나오는 것을 확인했어요.
export function mainScript(html) {
  const s = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return s.sort((a, b) => b.length - a.length)[0] || '';
}

const KW = /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/;

export function mask(js) {
  const out = js.split('');
  const n = js.length;
  const tpl = [];            // 템플릿 ${ 안의 중괄호 깊이 스택
  let i = 0;
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  function template() {      // i는 템플릿 글자 부분 시작(` 다음 또는 } 다음)
    const s = i;
    while (i < n) {
      const c = js[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { blank(s, i); i++; return; }
      if (c === '$' && js[i + 1] === '{') { blank(s, i); i += 2; tpl.push(0); return; }
      i++;
    }
    blank(s, i);
  }
  while (i < n) {
    const c = js[i];
    if (c === "'" || c === '"') { const s = i; i++; while (i < n && js[i] !== c && js[i] !== '\n') { if (js[i] === '\\') i++; i++; } i++; blank(s + 1, i - 1); continue; }
    if (c === '`') { i++; template(); continue; }
    if (c === '/' && js[i + 1] === '/') { const e = js.indexOf('\n', i); const end = e < 0 ? n : e; blank(i, end); i = end; continue; }
    if (c === '/' && js[i + 1] === '*') { const e = js.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; blank(i, end); i = end; continue; }
    if (c === '/') {
      let k = i - 1; while (k >= 0 && /\s/.test(js[k])) k--;
      const p = k >= 0 ? js[k] : '';
      if (!p || /[(,=:[!&|?{};+\-*%<>~^]/.test(p) || KW.test(js.slice(Math.max(0, k - 10), k + 1))) {
        const s = i; i++; let cls = false;
        while (i < n) { const d = js[i]; if (d === '\\') { i += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; i++; }
        i++; blank(s + 1, i - 1); while (/[a-z]/i.test(js[i] || '')) i++;
        continue;
      }
    }
    if (tpl.length) {
      if (c === '{') tpl[tpl.length - 1]++;
      else if (c === '}') { if (tpl[tpl.length - 1] === 0) { tpl.pop(); i++; template(); continue; } tpl[tpl.length - 1]--; }
    }
    i++;
  }
  return out.join('');
}

export function topNames(js) {
  const m = mask(js);
  const t = m.trim();
  const TOP = t[0] === '{' && t.endsWith('}') ? 1 : 0;
  const names = [];
  let depth = 0, paren = 0;
  const n = m.length;
  function declList(j) {
    let d = 0, take = true;
    while (j < n) {
      const c = m[j];
      if (take && d === 0) { const r = /^\s*([A-Za-z_$][\w$]*)/.exec(m.slice(j, j + 80)); if (r) { names.push(r[1]); j += r[0].length; take = false; continue; } take = false; }
      if (c === '(' || c === '[' || c === '{') d++;
      else if (c === ')' || c === ']' || c === '}') { if (d === 0) return j; d--; }
      else if (d === 0 && c === ';') return j;
      else if (d === 0 && c === ',') take = true;
      else if (d === 0 && c === '\n') {
        // 세미콜론 없는 줄바꿈: 앞 줄이 연산자로 끝나지 않고 다음 줄이 새 문장으로 시작하면 끝
        let a = j - 1; while (a >= 0 && /[ \t]/.test(m[a])) a--;
        const rest = m.slice(j + 1, j + 30);
        if (!/[=,+\-*/?:&|(\[{.]/.test(m[a]) && !/^\s*[.?:+\-*/&|=,)]/.test(rest)) return j;
      }
      j++;
    }
    return j;
  }
  for (let i = 0; i < n; i++) {
    const c = m[i];
    if (c === '{') { depth++; continue; }
    if (c === '}') { depth--; continue; }
    if (c === '(') { paren++; continue; }
    if (c === ')') { paren--; continue; }
    if (depth !== TOP || paren !== 0 || !/[A-Za-z_$]/.test(c) || (i > 0 && /[\w$.]/.test(m[i - 1]))) continue;
    const w = /^[A-Za-z_$][\w$]*/.exec(m.slice(i, i + 40))[0];
    if (w === 'function' || (w === 'async' && /^async\s+function\b/.test(m.slice(i, i + 20)))) {
      let a = i - 1; while (a >= 0 && /\s/.test(m[a])) a--;
      const f = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(m.slice(i, i + 120));
      if (f && !/[=(,:?&|!]/.test(m[a] || '')) names.push(f[1]);
      if (f) { i += f[0].length - 1; continue; }
    } else if (w === 'const' || w === 'let' || w === 'var') {
      const end = declList(i + w.length);
      // 선언 안의 괄호·중괄호는 건너뛰었으므로 깊이 그대로
      i = end - 1; continue;
    } else if (w === 'class') { const k = /^class\s+([A-Za-z_$][\w$]*)/.exec(m.slice(i, i + 80)); if (k) names.push(k[1]); }
    i += w.length - 1;
  }
  return names;
}
