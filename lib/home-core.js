/* 집길 주거(매매·전세·월세) 화면용 순수 함수 모음.
 * 화면(DOM)에 손대지 않고 숫자·문구만 계산해요. 브라우저에서는 window.JGHome, Node 테스트에서는 require로 써요.
 * 경매(au*)·정비사업(rd*) 코드는 여기에 넣지 않아요.
 */
(function (root) {
  'use strict';

  // 입력 칸별 허용 범위(단위: 만원). 범위를 넘으면 계산하지 않고 안내해요.
  var LIMITS = {
    'lc-p': { label: '집값', max: 500000 },          // 50억원
    'lc-i': { label: '연소득', max: 100000 },         // 10억원
    'lc-d': { label: '다른 대출 연 상환액', max: 50000 },
    'lc-r': { label: '금리', min: 0.1, max: 20, unit: '%' },
    'lc-y': { label: '대출 기간', min: 1, max: 50, unit: '년', int: true },
    'mn-d': { label: '보증금', max: 300000 },         // 30억원
    'mn-h': { label: '매매가', max: 500000 },
    'mn-r': { label: '월세', max: 1000 }              // 1천만원
  };

  // 목적별로 기억해 둘 입력 칸
  var INPUT_KEYS = {
    buy: ['lc-p', 'lc-i', 'lc-d', 'lc-r', 'lc-y'],
    jeonse: ['mn-d', 'mn-h'],
    monthly: ['mn-d', 'mn-r']
  };

  // 받침 여부로 조사를 골라요: josa('집값','은/는') → '집값은', josa('금리','이/가') → '금리가'
  function josa(word, pair) {
    var w = String(word), c = w.charCodeAt(w.length - 1), two = pair.split('/');
    var has = c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0;
    return w + (has ? two[0] : two[1]);
  }

  function fmtMan(v) {
    if (v >= 10000) return (Math.round(v / 1000) / 10) + '억원';
    return Math.round(v).toLocaleString('ko-KR') + '만원';
  }

  /** 입력값 검사. 빈칸은 value:null(오류 아님), 잘못된 값은 error 문구를 돌려줘요. */
  function validate(id, raw) {
    var lim = LIMITS[id] || { label: '값', max: Infinity };
    var s = raw == null ? '' : String(raw).trim().replace(/,/g, '');
    if (s === '') return { value: null, error: null };
    var n = Number(s);
    if (!isFinite(n)) return { value: null, error: josa(lim.label, '은/는') + ' 숫자로 넣어 주세요.' };
    if (n < 0) return { value: null, error: josa(lim.label, '은/는') + ' 0보다 작을 수 없어요.' };
    var min = lim.min != null ? lim.min : 0;
    if (n < min) return { value: null, error: josa(lim.label, '은/는') + ' ' + min + (lim.unit || '만원') + ' 이상으로 넣어 주세요.' };
    if (n > lim.max) {
      var mx = lim.unit ? lim.max + lim.unit : fmtMan(lim.max);
      return { value: null, error: josa(lim.label, '이/가') + ' 너무 커요. 최대 ' + mx + '까지 계산해요. 단위(만원)를 확인해 주세요.' };
    }
    if (lim.int && Math.floor(n) !== n) return { value: null, error: josa(lim.label, '은/는') + ' 정수로 넣어 주세요.' };
    return { value: n, error: null };
  }

  /** 저장된 입력값 중 지금 목적에 맞는 칸만 골라요. base(처음 기본값)가 바뀌었으면 그 칸은 버려요. */
  function pickSaved(saved, goal, base) {
    var keys = INPUT_KEYS[goal] || [];
    var out = {};
    if (!saved || typeof saved !== 'object') return out;
    var vals = saved.vals || {};
    var oldBase = saved.base || {};
    base = base || {};
    keys.forEach(function (k) {
      if (!(k in vals)) return;
      if (k in base && String(oldBase[k]) !== String(base[k])) return; // 조건을 다시 입력해 기본값이 달라졌으면 새 기본값을 써요
      var v = validate(k, vals[k]);
      if (v.error) return;
      out[k] = vals[k];
    });
    return out;
  }

  /** 결과 맨 위 "지금 할 일" 3가지. go는 이동할 칸 id. */
  function nextActions(goal, st) {
    st = st || {};
    var a = [];
    var yes = st.yes || 0, may = st.may || 0;
    if (goal === 'buy' || goal === 'save' || !goal) {
      a.push(st.hasIncome && st.hasPrice
        ? { t: '대출 한도 추정치 확인하기', d: '입력한 집값·소득으로 계산한 추정치예요. 실제 한도는 은행 심사 뒤 정해져요.', go: 's-rule' }
        : { t: '집값과 연소득 넣어 보기', d: '대출 한도와 필요한 내 돈을 추정할 수 있어요.', go: 's-rule' });
    } else {
      a.push(st.hasDeposit
        ? { t: '필요한 내 돈 확인하기', d: '보증금과 부대비용을 합친 추정치예요.', go: 's-money' }
        : { t: (goal === 'monthly' ? '보증금·월세' : '보증금') + ' 넣어 보기', d: '필요한 내 돈과 대출 방법을 비교해 드려요.', go: 's-money' });
    }
    if (yes || may) {
      a.push({ t: '지원 제도 ' + (yes + may) + '개 조건 확인하기',
        d: (yes ? '입력한 조건에 맞는 제도 ' + yes + '개' : '') + (yes && may ? ', ' : '') + (may ? '추가 확인이 필요한 제도 ' + may + '개' : '') + '. 실제 대상 여부는 기관 심사로 정해져요.',
        go: 's-rec' });
    } else {
      a.push({ t: '맞는 지원 제도 다시 찾아보기', d: '지금 조건으로 맞는 제도가 없어요. 조건을 바꿔 다시 확인해 보세요.', go: 's-rec' });
    }
    var rent = goal === 'jeonse' || goal === 'monthly';
    var left = (st.ckTotal || 0) - (st.ckDone || 0);
    a.push(rent
      ? { t: '계약 전 체크리스트 ' + (left > 0 ? left + '개 남음' : '다시 점검'), d: '등기부등본·선순위 채권·보증보험 가입 가능 여부를 계약 전에 확인하세요.', go: 's-safe' }
      : { t: '사기 수법과 계약 전 확인 사항 보기', d: '진짜 집주인인지, 잔금 전 권리 변동이 없는지 확인하는 방법이에요.', go: 's-safe' });
    return a.slice(0, 3);
  }

  /** "이 결과의 기준" 줄. data: {policiesVersion, loanAsOf, loanAssume:{rate,years}, stress, pricesWeek, pricesAsOf, sourcesChecked} */
  function basisLines(goal, data) {
    data = data || {};
    var out = [];
    if (data.policiesVersion) out.push(['지원 제도 자료', data.policiesVersion + ' 기준']);
    if (data.loanAsOf) out.push(['대출 규칙(LTV·DSR)', data.loanAsOf + ' 기준']);
    if (goal === 'buy' || goal === 'save' || !goal) {
      if (data.loanAssume) out.push(['대출 계산 가정', '금리 연 ' + data.loanAssume.rate + '%' + (data.stress ? ' + 스트레스 ' + data.stress + '%p' : '') + ', ' + data.loanAssume.years + '년 원리금균등, 감정가 = 입력한 집값']);
      out.push(['세금·비용 가정', '1주택·전용 85㎡ 이하 취득세, 중개보수는 법정 상한의 70~100%']);
    } else {
      out.push(['대출 계산 가정', '은행 전세대출 금리 연 ' + (data.jeonseRate || 4) + '%, 이자만 내는 방식']);
      out.push(['비용 가정', '중개보수는 법정 상한의 70~100%, 이사비 등은 대략치']);
    }
    if (data.pricesWeek) out.push(['시세', data.pricesWeek + (data.pricesAsOf ? ' (' + data.pricesAsOf + ' 조사)' : '')]);
    return out;
  }

  /** 지원 제도 판정(true/null/false)을 확정이 아닌 상태 표시로 바꿔요 */
  function policyStatus(ok) {
    if (ok === true) return { k: 'cond', label: '입력 조건 충족 · 심사 전' };
    if (ok === false) return { k: 'no', label: '조건 안 맞음' };
    return { k: 'unk', label: '확인 필요' };
  }

  /** 전세가율 안내. 전세가율만으로 안전하다고 말하지 않아요. hp(매매가)가 없거나 잘못되면 null */
  function jeonseRatioView(dep, hp) {
    if (!(dep > 0) || !(hp > 0) || !isFinite(dep) || !isFinite(hp)) return null;
    var r = dep / hp * 100, level, text;
    if (r >= 80) {
      level = 'bad';
      text = '매우 높아요. 집값이 조금만 내려도 보증금을 돌려받기 어려울 수 있는 위험 신호예요. 반환보증 가입이 거절될 수 있으니 계약 전에 꼭 확인하세요.';
    } else if (r >= 70) {
      level = 'mid';
      text = '높은 편이에요. 근저당 같은 선순위 채권까지 더하면 위험할 수 있어요. 등기부등본과 반환보증 가입 가능 여부를 꼭 확인하세요.';
    } else {
      level = 'info';
      text = '낮은 편이지만 이 숫자만으로는 안전한지 알 수 없어요. 근저당·앞선 세입자 보증금·집주인 세금 체납을 더해서 따져 봐야 해요.';
    }
    if (r > 100) text = '보증금이 매매가보다 많아요(깡통전세). ' + text;
    return { ratio: r, level: level, text: text };
  }

  /** 체크리스트 요약: checked는 {번호: true} 모양, items는 [질문, 설명, 짧은 이름] 배열 */
  function ckSummary(checked, items) {
    checked = checked || {};
    var left = [];
    // 항목에 고유 id(it[3])가 있으면 id로, 없으면 예전처럼 번호로 봐요.
    items.forEach(function (it, i) { var on = it[3] ? checked[it[3]] : (checked[i] || checked[String(i)]); if (!on) left.push(it[2] || it[0]); });
    var total = items.length, done = total - left.length;
    var msg = done + ' / ' + total + ' 확인' + (left.length ? ' · 미확인 ' + left.length + '개' : '');
    var note = left.length
      ? '미확인 항목은 계약 전에 꼭 확인하세요.'
      : '모두 체크했어요. 체크리스트는 위험을 줄이는 도구일 뿐 안전을 보장하지 않아요. 불안하면 전세피해지원센터에 상담하세요.';
    return { done: done, total: total, left: left, msg: msg, note: note };
  }


  // ---------- 계약 전 체크리스트 상태 (HOME-002) ----------
  // 항목마다 고유 id와 revision(rev)을 둬요. 문구·법적 의미가 바뀌면 rev를 올리고, 예전 rev로 체크한 기록은
  // "확인함"으로 세지 않아요(다시 확인 필요). 저장 키는 'jg-ck2'(schemaVersion 2). 예전 'jg-ck'(번호 기반)는
  // 지우지 않고 이력으로만 읽어요. 같은 계약인지 알 수 없으므로 예전 체크는 자동으로 인정하지 않아요.
  var CK_SCHEMA = 2;
  // 예전(v1, 번호 기반) 0~9번 → 고유 id. v1 문구는 모두 rev 1이에요.
  var CK_LEGACY_V1 = ['owner', 'senior-debt', 'ratio-senior', 'seizure-trust', 'illegal-building', 'tax-arrears', 'broker', 'return-guarantee', 'balance-day-registry', 'movein-fixdate'];

  function ckParse(raw) {
    // raw: localStorage 문자열(또는 이미 읽은 값). 손상·알 수 없는 버전은 null.
    var v = raw;
    if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch (e) { return null; } }
    if (!v || typeof v !== 'object' || Array.isArray(v) || v.schemaVersion !== CK_SCHEMA) return null;
    var items = {};
    if (v.items && typeof v.items === 'object' && !Array.isArray(v.items)) {
      Object.keys(v.items).forEach(function (id) {
        var x = v.items[id];
        if (x && typeof x === 'object' && typeof x.rev === 'number' && isFinite(x.rev)) items[id] = { checked: x.checked === true, rev: x.rev, at: typeof x.at === 'string' ? x.at : null };
      });
    }
    var legacy = null;
    if (v.legacy && typeof v.legacy === 'object' && v.legacy.items && typeof v.legacy.items === 'object') {
      legacy = { from: 'jg-ck', items: {}, used: v.legacy.used === true };
      Object.keys(v.legacy.items).forEach(function (id) { var x = v.legacy.items[id]; if (x && x.checked === true) legacy.items[id] = { checked: true, rev: typeof x.rev === 'number' ? x.rev : 1 }; });
    }
    return { schemaVersion: CK_SCHEMA, items: items, legacy: legacy };
  }

  function ckLegacyItems(rawV1) {
    // 예전 번호 기반 {"0":true,...}. 손상·형식 다름이면 빈 목록.
    var v = rawV1;
    if (typeof rawV1 === 'string') { try { v = JSON.parse(rawV1); } catch (e) { return {}; } }
    var out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    CK_LEGACY_V1.forEach(function (id, i) { if (v[i] === true || v[String(i)] === true) out[id] = { checked: true, rev: 1 }; });
    return out;
  }

  // 저장된 값 → 현재 상태(v2). 여러 번 불러도 결과가 같아요(멱등). 예전 체크는 legacy(이력)로만 옮겨요.
  function ckMigrate(rawV2, rawV1) {
    var st = ckParse(rawV2);
    if (st) return st;
    var leg = ckLegacyItems(rawV1);
    return { schemaVersion: CK_SCHEMA, items: {}, legacy: Object.keys(leg).length ? { from: 'jg-ck', items: leg, used: false } : null };
  }

  // 화면 표시용 계산. items: CK 배열([질문, 설명, 짧은 이름, id, rev]). 모든 표시(지금 할 일·체크리스트·요약)가 이 함수만 써요.
  function ckView(state, items) {
    state = state || { items: {}, legacy: null };
    var rows = items.map(function (it, i) {
      var id = it[3], rev = it[4] || 1, rec = state.items[id], leg = state.legacy && !state.legacy.used ? state.legacy.items[id] : null;
      var checked = !!(rec && rec.checked && rec.rev === rev);
      var stale = !!(rec && rec.checked && rec.rev !== rev);            // 예전 문구로 체크 → 다시 확인
      var legacyChanged = !checked && !!(leg && leg.rev !== rev);        // 예전 체크했지만 항목이 바뀜
      var legacySame = !checked && !!(leg && leg.rev === rev);           // 예전 체크, 항목 그대로(같은 계약이면 이어 쓰기 가능)
      return { id: id, rev: rev, idx: i, label: it[2] || it[0], checked: checked, recheck: stale || legacyChanged, resumable: legacySame };
    });
    var done = rows.filter(function (r) { return r.checked; }).length;
    return { rows: rows, done: done, total: rows.length,
      left: rows.filter(function (r) { return !r.checked; }).map(function (r) { return r.label; }),
      recheck: rows.filter(function (r) { return r.recheck; }).length,
      resumable: rows.filter(function (r) { return r.resumable; }).map(function (r) { return r.id; }) };
  }

  // 체크 하나 바꾸기 → 새 상태(원본은 그대로). today: 'YYYY-MM-DD'
  function ckToggle(state, items, id, checked, today) {
    var it = items.filter(function (x) { return x[3] === id; })[0];
    if (!it) return state;
    var next = JSON.parse(JSON.stringify(state));
    next.items[id] = { checked: checked === true, rev: it[4] || 1, at: today || null };
    return next;
  }

  // "같은 집(계약)이에요" 확인 뒤: 항목이 바뀌지 않은 예전 체크만 이어 쓰고, 이력은 사용함으로 표시(다시 묻지 않음).
  function ckResume(state, items, today) {
    var next = JSON.parse(JSON.stringify(state));
    ckView(state, items).rows.forEach(function (r) { if (r.resumable) next.items[r.id] = { checked: true, rev: r.rev, at: today || null, from: 'legacy' }; });
    if (next.legacy) next.legacy.used = true;
    return next;
  }
  // 이어 쓰지 않기: 이력은 남기고 다시 묻지 않아요.
  function ckDismissLegacy(state) { var next = JSON.parse(JSON.stringify(state)); if (next.legacy) next.legacy.used = true; return next; }

  var api = { CK_SCHEMA: CK_SCHEMA, CK_LEGACY_V1: CK_LEGACY_V1, ckParse: ckParse, ckMigrate: ckMigrate, ckView: ckView, ckToggle: ckToggle, ckResume: ckResume, ckDismissLegacy: ckDismissLegacy, policyStatus: policyStatus, jeonseRatioView: jeonseRatioView, ckSummary: ckSummary, josa: josa, LIMITS: LIMITS, INPUT_KEYS: INPUT_KEYS, validate: validate, pickSaved: pickSaved, nextActions: nextActions, basisLines: basisLines, fmtMan: fmtMan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGHome = api;
})(typeof self !== 'undefined' ? self : this);
