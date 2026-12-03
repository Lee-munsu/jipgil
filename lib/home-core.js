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


  // ---------- 계약 전 체크리스트 상태 (HOME-002, HOME-DEV-002 보완) ----------
  // 항목마다 고유 id와 revision(rev)을 둬요. 문구·법적 의미가 바뀌면 rev를 올리고, 예전 rev로 체크한 기록은
  // "확인함"으로 세지 않아요(다시 확인 필요). 저장 키는 'jg-ck2'(schemaVersion 2). 예전 'jg-ck'(번호 기반)는
  // 지우지 않고 이력으로만 읽어요. 같은 계약인지 알 수 없으므로 예전 체크는 자동으로 인정하지 않아요.
  //
  // 저장 형식(v2, 필드 추가는 하위 호환):
  //   items[id]  = { checked, rev, at(사용자가 실제로 체크한 날 | null=모름), from?('legacy'), migratedAt?(이어 쓴 날) }
  //   legacy     = { from:'jg-ck', items, used, decision('same'|'other'|null), decidedAt }
  //   archive    = [{ endedAt, items, kind }]   "새 계약 시작" 때 옮긴 이전 계약 기록(최근 3개)
  //   contract   = { kind('new'|'change'|'renewal'), startedAt }   지금 기록이 어떤 계약 건인지(HOME-DEV-003)
  // 같은 집·같은 집주인이라는 이유만으로는 이어 쓰지 않아요. 이어 쓰기는 "같은 계약서(진행 중인 같은 계약 건)"일 때만.
  var CK_SCHEMA = 2;
  // 예전(v1, 번호 기반) 0~9번 → 고유 id. v1 문구는 모두 rev 1이에요.
  var CK_LEGACY_V1 = ['owner', 'senior-debt', 'ratio-senior', 'seizure-trust', 'illegal-building', 'tax-arrears', 'broker', 'return-guarantee', 'balance-day-registry', 'movein-fixdate'];
  // 시점이 정해진 확인(잔금일 당일)은 문구가 같아도 예전 기록으로 이어 쓰지 않아요.
  var CK_NO_INHERIT = ['balance-day-registry'];
  var CK_ARCHIVE_MAX = 3;
  var CK_KINDS = ['new', 'change', 'renewal'];   // 새 계약 · 변경 계약(조건 변경) · 갱신(재계약). 모두 처음부터 확인
  var DAY = /^\d{4}-\d{2}-\d{2}$/;
  function day(v) { return typeof v === 'string' && DAY.test(v) ? v : null; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function schemaNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : NaN;
    if (typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v)) return parseFloat(v);
    return NaN;
  }

  function parseItems(src) {
    var items = {};
    if (src && typeof src === 'object' && !Array.isArray(src)) {
      Object.keys(src).forEach(function (id) {
        var x = src[id];
        if (!x || typeof x !== 'object' || typeof x.rev !== 'number' || !isFinite(x.rev)) return;
        var r = { checked: x.checked === true, rev: x.rev, at: day(x.at) };
        if (x.from === 'legacy' || x.from === 'legacy-unverified') r.from = x.from;   // 이전 출처 보존
        if (day(x.migratedAt)) r.migratedAt = x.migratedAt;
        items[id] = r;
      });
    }
    return items;
  }

  // 저장 원본 살펴보기: empty(없음) / ok / future(이 화면보다 새 형식) / corrupt(손상·알 수 없음)
  function ckInspect(raw) {
    if (raw == null) return { kind: 'empty', state: null };
    var v = raw;
    if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch (e) { return { kind: 'corrupt', state: null }; } }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { kind: 'corrupt', state: null };
    var sv = schemaNum(v.schemaVersion);
    // 2보다 큰 숫자(3, 3.5, "3" 같은 숫자 문자열 포함)는 이 화면보다 새 형식으로 보고 덮어쓰지 않아요(HOME-DEV-005).
    // 무한대·숫자 아님·2보다 작음은 알 수 없는 형식(손상)으로 보고 백업 후 덮어써요.
    if (sv > CK_SCHEMA) return { kind: 'future', state: null, version: v.schemaVersion };
    if (v.schemaVersion !== CK_SCHEMA) return { kind: 'corrupt', state: null };
    var legacy = null;
    if (v.legacy && typeof v.legacy === 'object' && v.legacy.items && typeof v.legacy.items === 'object') {
      var dec = v.legacy.decision === 'same' || v.legacy.decision === 'other' ? v.legacy.decision : null;
      legacy = { from: 'jg-ck', items: {}, used: v.legacy.used === true || !!dec, decision: dec, decidedAt: day(v.legacy.decidedAt) };
      Object.keys(v.legacy.items).forEach(function (id) { var x = v.legacy.items[id]; if (x && x.checked === true) legacy.items[id] = { checked: true, rev: typeof x.rev === 'number' ? x.rev : 1 }; });
    }
    var archive = Array.isArray(v.archive) ? v.archive.filter(function (a) { return a && typeof a === 'object'; }).slice(-CK_ARCHIVE_MAX)
      .map(function (a) { var o = { endedAt: day(a.endedAt), items: parseItems(a.items) }; if (CK_KINDS.indexOf(a.kind) >= 0) o.kind = a.kind; return o; }) : [];
    var st = { schemaVersion: CK_SCHEMA, items: parseItems(v.items), legacy: legacy };
    if (archive.length) st.archive = archive;
    if (v.contract && typeof v.contract === 'object' && CK_KINDS.indexOf(v.contract.kind) >= 0) st.contract = { kind: v.contract.kind, startedAt: day(v.contract.startedAt) };
    // cb08c62(HOME-002) 형식: 이어 쓰기/거절 뒤 decision 없이 used만 남고, 이어 쓴 항목이 at=그날·출처 없이 저장됐어요.
    // 그 날짜는 실제 확인일이 아닐 수 있고 되찾을 수 없어요 → 예전 기록과 같은 항목은 at을 지우고(null, 날짜를 만들지 않음)
    // 'legacy-unverified'로 표시해요. 잔금일 확인은 ckView에서 다시 확인으로 돌려요.
    // 판정은 한 번만 해요(HOME-DEV-005): 결과를 decision에 남기면 저장돼서, 다음에 불러올 때 사용자가 새 코드에서 직접 한 체크를
    // '이어 쓴 기록'으로 잘못 바꾸지 않아요(잔금일 등기부 확인이 사라지던 문제).
    if (legacy && legacy.used && !legacy.decision) {
      var converted = 0;
      Object.keys(st.items).forEach(function (id) {
        var r = st.items[id], lg = legacy.items[id];
        if (r.checked && !r.from && lg && lg.rev === r.rev) { r.at = null; r.from = 'legacy-unverified'; converted++; }
      });
      legacy.decision = converted ? 'same' : 'other';
    }
    return { kind: 'ok', state: st };
  }

  function ckParse(raw) { return ckInspect(raw).state; }   // 예전 이름 유지: ok가 아니면 null

  function ckLegacyItems(rawV1) {
    // 예전 번호 기반 {"0":true,...}. 손상·형식 다름이면 빈 목록.
    var v = rawV1;
    if (typeof rawV1 === 'string') { try { v = JSON.parse(rawV1); } catch (e) { return {}; } }
    var out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    CK_LEGACY_V1.forEach(function (id, i) { if (v[i] === true || v[String(i)] === true) out[id] = { checked: true, rev: 1 }; });
    return out;
  }

  // 저장된 값 → 현재 상태(v2). 여러 번 불러도 결과가 같아요(멱등).
  // - v2가 있으면 예전 기록을 다시 읽지 않아요.
  // - 미래 버전이면 읽기 전용(readOnly:'future'): 예전 기록도 다시 옮기지 않고, 원본은 덮어쓰지 않아요.
  // - 손상이면 예전 기록을 이력으로만 다시 읽고, 첫 저장 전에 원본을 백업하도록 표시(recovered:'corrupt').
  function ckMigrate(rawV2, rawV1) {
    var ins = ckInspect(rawV2);
    if (ins.kind === 'ok') return ins.state;
    if (ins.kind === 'future') return { schemaVersion: CK_SCHEMA, items: {}, legacy: null, readOnly: 'future', foundVersion: ins.version };
    var leg = ckLegacyItems(rawV1);
    var st = { schemaVersion: CK_SCHEMA, items: {}, legacy: Object.keys(leg).length ? { from: 'jg-ck', items: leg, used: false, decision: null, decidedAt: null } : null };
    if (ins.kind === 'corrupt') st.recovered = 'corrupt';
    return st;
  }

  // 화면 표시용 계산. items: CK 배열([질문, 설명, 짧은 이름, id, rev]). 모든 표시(지금 할 일·체크리스트·요약)가 이 함수만 써요.
  function ckView(state, items) {
    state = state || { items: {}, legacy: null };
    var L = state.legacy, sameContract = !!(L && L.decision !== 'other' && !state.contract);   // 다른 계약으로 정했거나 계약이 이미 시작됐으면 예전 기록은 표시에도 안 씀
    var rows = items.map(function (it, i) {
      var id = it[3], rev = it[4] || 1, rec = state.items[id], leg = sameContract ? L.items[id] : null;
      var inheritedRec = !!(rec && rec.from);                                            // 'legacy' | 'legacy-unverified'
      var checked = !!(rec && rec.checked && rec.rev === rev) && !(inheritedRec && CK_NO_INHERIT.indexOf(id) >= 0);
      var why = null;
      if (!checked) {
        if (rec && rec.checked && rec.rev !== rev) why = 'changed';                    // 예전 문구로 체크 → 다시 확인
        else if (leg && leg.rev !== rev) why = 'changed';                               // 예전 체크, 항목이 바뀜(이어 쓰기·결정 뒤에도 유지)
        else if ((leg || inheritedRec) && CK_NO_INHERIT.indexOf(id) >= 0) why = 'time'; // 잔금일 당일 확인은 이어 쓰지 않음
      }
      // 이어 쓰기 후보: 아직 결정 전, 지금 기록이 없음(명시적으로 해제한 항목 제외), 항목 그대로, 시점 확인 아님
      var resumable = !!(L && !L.used && !state.contract && leg && !rec && leg.rev === rev && CK_NO_INHERIT.indexOf(id) < 0);
      return { id: id, rev: rev, idx: i, label: it[2] || it[0], checked: checked, recheck: !!why, recheckWhy: why, resumable: resumable,
        at: checked ? rec.at : null, inherited: !!(checked && inheritedRec), dateUnknown: !!(checked && !rec.at) };
    });
    var done = rows.filter(function (r) { return r.checked; }).length;
    return { rows: rows, done: done, total: rows.length,
      left: rows.filter(function (r) { return !r.checked; }).map(function (r) { return r.label; }),
      recheck: rows.filter(function (r) { return r.recheck; }).length,
      resumable: rows.filter(function (r) { return r.resumable; }).map(function (r) { return r.id; }),
      readOnly: state.readOnly || null,
      contract: state.contract || null,
      hasRecord: Object.keys(state.items).length > 0 };
  }

  // 체크 하나 바꾸기 → 새 상태(원본은 그대로). today: 'YYYY-MM-DD'. 사용자가 직접 바꾼 값이라 이전 출처 표시는 지워요.
  function ckToggle(state, items, id, checked, today) {
    var it = items.filter(function (x) { return x[3] === id; })[0];
    if (!it) return state;
    var next = clone(state);
    next.items[id] = { checked: checked === true, rev: it[4] || 1, at: day(today) };
    return next;
  }

  // "같은 계약이에요" 확인 뒤: 항목이 바뀌지 않은 예전 체크만 이어 써요. 실제 확인일은 모르니 at=null,
  // 이어 쓴 날은 migratedAt에 따로 적어요. 이력은 결정됨으로 표시(다시 묻지 않음).
  function ckResume(state, items, today) {
    if (!state.legacy || state.legacy.used) return state;
    var next = clone(state);
    ckView(state, items).rows.forEach(function (r) { if (r.resumable) next.items[r.id] = { checked: true, rev: r.rev, at: null, from: 'legacy', migratedAt: day(today) }; });
    next.legacy.used = true; next.legacy.decision = 'same'; next.legacy.decidedAt = day(today);
    return next;
  }
  // "다른 계약이에요": 하나도 이어 쓰지 않아요. 이력은 남기고 다시 묻지 않아요.
  function ckDismissLegacy(state, today) {
    if (!state.legacy || state.legacy.used) return state;
    var next = clone(state);
    next.legacy.used = true; next.legacy.decision = 'other'; next.legacy.decidedAt = day(today);
    return next;
  }
  // "새 계약 시작": 지금 기록을 이전 계약 기록(archive)으로 옮기고 비워요. 예전 jg-ck 이력도 이 계약에는 쓰지 않아요.
  // kind: 'new' 새 계약 · 'change' 변경 계약 · 'renewal' 갱신(재계약). 어느 쪽이든 모든 항목을 비워요(같은 집·집주인이어도 승계 없음).
  function ckNewContract(state, today, kind) {
    var next = clone(state);
    var arch = Array.isArray(next.archive) ? next.archive : [];
    if (Object.keys(next.items).length) { var a = { endedAt: day(today), items: next.items }; if (next.contract) a.kind = next.contract.kind; arch.push(a); }
    next.items = {};
    next.contract = { kind: CK_KINDS.indexOf(kind) >= 0 ? kind : 'new', startedAt: day(today) };
    if (arch.length) next.archive = arch.slice(-CK_ARCHIVE_MAX);
    if (next.legacy && next.legacy.decision !== 'other') { next.legacy.used = true; next.legacy.decision = 'other'; next.legacy.decidedAt = day(today); }
    delete next.recovered;
    return next;
  }
  var CK_KIND_NAME = { 'new': '새 계약', change: '변경 계약', renewal: '갱신(재계약)' };
  // 화면 표시: "지금 기록: 갱신(재계약) · 2026-12-03 시작". 계약 정보가 없으면 빈 문자열.
  function ckContractLabel(c) { return c ? '지금 기록: ' + (CK_KIND_NAME[c.kind] || '새 계약') + (day(c.startedAt) ? ' · ' + c.startedAt + ' 시작' : '') : ''; }
  // 저장해도 되는지: 미래 버전 원본은 덮어쓰지 않아요.
  function ckWritable(state) { return !(state && state.readOnly); }
  // 저장용 값(화면 전용 표시 필드는 빼요)
  function ckSerialize(state) {
    var o = { schemaVersion: CK_SCHEMA, items: state.items, legacy: state.legacy || null };
    if (state.archive && state.archive.length) o.archive = state.archive;
    if (state.contract) o.contract = state.contract;
    return JSON.stringify(o);
  }

  // ---------- 개인정보 삭제 연계용 HOME 초기화 훅 (HOME-DEV-003, 화면 연결 전) ----------
  // 공통 삭제 인터페이스(호출 방식·버튼·확인 화면)는 INT 담당이라 여기서 정하지 않아요. HOME은 아래만 준비해요.
  //  - HOME_KEYS: HOME이 이 기기에 남기는 키 목록(lib/storage-core.js KEYS와 맞춰야 함 — jg-ck2.bak은 아직 거기 없음)
  //  - homeClear(store, scope): 'contract' = 계약 초기화(지금 체크만 비움, 이력·입력값 유지 → ckNewContract와 같음)
  //                              'all'      = HOME 저장값 전체 삭제(체크·보관 기록·백업·예전 기록·계산기 입력·청약 가점)
  //    등록된 키만 지우고(localStorage.clear 금지) 다시 읽어 확인, 실패 목록을 돌려줘요. 미래 버전 원본도 'all'에서는 지워요(사용자 요청 삭제).
  var HOME_KEYS = [
    { key: 'jg-ck2', kind: 'record', label: '계약 전 체크(지금 기록·이전 계약 보관 기록 포함)' },
    { key: 'jg-ck2.bak', kind: 'record', label: '계약 전 체크 백업(손상된 기록 복사본)' },
    { key: 'jg-ck', kind: 'record', label: '계약 전 체크(예전 형식)' },
    { key: 'jg-inputs', kind: 'personal', label: '계산기에 넣은 금액' },
    { key: 'jg-score', kind: 'personal', label: '청약 가점 입력' }
  ];
  function sget(store, k) { try { return store.getItem(k); } catch (e) { return null; } }
  function homeClear(store, scope, today) {
    if (scope === 'contract') {
      var raw = sget(store, 'jg-ck2'), st = ckMigrate(raw, sget(store, 'jg-ck'));
      if (!ckWritable(st)) return { ok: false, scope: scope, removed: [], failed: ['jg-ck2'], error: 'future-schema' };
      var s2 = ckSerialize(ckNewContract(st, today, 'new'));
      try { store.setItem('jg-ck2', s2); } catch (e) { /* 아래에서 확인 */ }
      var ok = sget(store, 'jg-ck2') === s2;
      return { ok: ok, scope: scope, removed: [], failed: ok ? [] : ['jg-ck2'] };
    }
    // CT-094: 저장값 삭제는 공통 삭제 모듈(#22 lib/storage-core.js, INT 소유)만 해요. HOME은 지우지도 다시 쓰지도 않고,
    // 삭제 뒤 메모리·화면만 homeApplyReset 훅으로 정리해요.
    if (scope === 'all') return { ok: false, scope: scope, removed: [], failed: [], error: 'deletion-is-int' };
    return { ok: false, scope: scope, removed: [], failed: [], error: 'unknown-scope' };
  }

  // ---------- 삭제 뒤 HOME 메모리·화면 정리 훅 (HOME-DEV-005, CT-094) ----------
  // 공통 삭제 모듈이 지운 키를 알려 주면({removed, kinds, source}) HOME 화면 안 상태만 비워요.
  // 규칙: 저장소에 접근하지 않아요(store 인자 없음) · 동기 · 여러 번 불러도 같은 결과 · 지워진 키를 다시 쓰지 않아요.
  // 다시 쓰이는 길(index.html, 확인함):
  //  - saveInputs(): 화면 입력칸 값을 통째로 jg-inputs에 써요 → calcLoan·calcMoney가 부름. 칸을 비우지 않고 계산을 다시 하면 되살아나요.
  //  - calcScore(): 부를 때마다 jg-score에 써요.
  //  - ckSave(): 메모리의 체크 상태(CKS)를 통째로 써요 → 지우기 전 상태가 남아 있으면 체크 한 번에 되살아나요.
  // 그래서 훅은 (1) CKS를 버리고 (2) 입력칸을 이벤트 없이 비우고 (3) 읽기 전용 다시 그리기만 해요. 계산·저장 함수는 부르지 않아요.
  var SCORE_FIELDS = ['s-hy', 's-dep', 's-acc'];
  var HOME_FORBIDDEN_IN_RESET = ['saveInputs', 'calcLoan', 'calcMoney', 'calcScore', 'ckSave', 'restoreInputs', 'homeClear', 'localStorage', 'store.set', 'store.get'];
  function homeResetPlan(ctx) {
    var removed = ctx && Array.isArray(ctx.removed) ? ctx.removed : [];
    function has(k) { return removed.indexOf(k) >= 0; }
    var plan = { source: ctx && ctx.source === 'other-tab' ? 'other-tab' : 'this-tab', checklist: has('jg-ck2') || has('jg-ck'), inputs: has('jg-inputs'), score: has('jg-score'), inputFields: [], scoreFields: [] };
    if (plan.inputs) Object.keys(INPUT_KEYS).forEach(function (g) { INPUT_KEYS[g].forEach(function (id) { if (plan.inputFields.indexOf(id) < 0) plan.inputFields.push(id); }); });
    if (plan.score) plan.scoreFields = SCORE_FIELDS.slice();
    plan.staleResults = plan.inputs || plan.score;
    plan.needed = plan.checklist || plan.inputs || plan.score;
    return plan;
  }
  // env: { dropChecklist(), blankFields(ids), markResultsStale(), repaintChecklist() }  — 모두 저장소를 쓰지 않는 함수여야 해요.
  // 한 단계가 실패해도 나머지를 끝까지 하고, 마지막에 한꺼번에 예외를 던져요(공통 삭제 모듈이 오류로 기록하게).
  function homeApplyReset(ctx, env) {
    var plan = homeResetPlan(ctx), done = [], errors = [];
    env = env || {};
    function step(name, fn, arg) {
      if (typeof fn !== 'function') { errors.push(name + ':missing'); return; }
      try { fn(arg); done.push(name); } catch (e) { errors.push(name + ':' + (e && e.message || e)); }
    }
    if (plan.checklist) step('dropChecklist', env.dropChecklist);
    if (plan.inputFields.length || plan.scoreFields.length) step('blankFields', env.blankFields, plan.inputFields.concat(plan.scoreFields));
    if (plan.staleResults) step('markResultsStale', env.markResultsStale);
    if (plan.checklist) step('repaintChecklist', env.repaintChecklist);
    if (errors.length) { var err = new Error(errors.join('; ')); err.plan = plan; err.done = done; throw err; }
    return { plan: plan, done: done };
  }

  var api = { CK_SCHEMA: CK_SCHEMA, CK_LEGACY_V1: CK_LEGACY_V1, CK_NO_INHERIT: CK_NO_INHERIT, ckInspect: ckInspect, ckParse: ckParse, ckMigrate: ckMigrate, ckView: ckView, ckToggle: ckToggle, ckResume: ckResume, ckDismissLegacy: ckDismissLegacy, ckNewContract: ckNewContract, ckWritable: ckWritable, ckSerialize: ckSerialize, CK_KINDS: CK_KINDS, ckContractLabel: ckContractLabel, HOME_KEYS: HOME_KEYS, homeClear: homeClear, homeResetPlan: homeResetPlan, homeApplyReset: homeApplyReset, SCORE_FIELDS: SCORE_FIELDS, HOME_FORBIDDEN_IN_RESET: HOME_FORBIDDEN_IN_RESET, policyStatus: policyStatus, jeonseRatioView: jeonseRatioView, ckSummary: ckSummary, josa: josa, LIMITS: LIMITS, INPUT_KEYS: INPUT_KEYS, validate: validate, pickSaved: pickSaved, nextActions: nextActions, basisLines: basisLines, fmtMan: fmtMan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JGHome = api;
})(typeof self !== 'undefined' ? self : this);
