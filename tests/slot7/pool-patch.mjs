// 슬롯7 후보 패치 A: 낙찰가×0.99 자동 차감 제거 + '실제 배당할 금액(pool)' 별도 입력.
// index.html을 직접 고치지 않아요. 메모리(또는 별도 출력 파일)에서만 바꿔 시험하고, 승인된 슬롯에서 같은 변환을 적용해요.
//   node tests/slot7/pool-patch.mjs <출력.html>      ← index.html을 읽어 패치본을 다른 파일로 씀(원본 불변)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const once = (s, from, to, tag) => {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`slot7 패치 앵커 불일치(${tag}): ${n}곳 — index.html이 바뀌었어요`);
  return s.replace(from, () => to);
};

export function applyPoolPatch(s) {
  // ── 계산 (AUCALC 구간) ──
  s = once(s, "const dep=num(t.dep),bid=num(t.bid),sen=num(t.sen);",
    "const dep=num(t.dep),bid=num(t.bid),sen=num(t.sen),pl=num(t.pool);", 'num');
  s = once(s, "if(sen.st==='bad'||(sen.v!=null&&(sen.v<0||sen.v>MAXW)))err.push('sen');",
    "if(sen.st==='bad'||(sen.v!=null&&(sen.v<0||sen.v>MAXW)))err.push('sen');if(pl.st==='bad'||(pl.v!=null&&(pl.v<0||pl.v>MAXW)))err.push('pool');", 'err');
  s = once(s, "const pool=B!=null?B*0.99:null;  // 경매 비용 약 1%를 뺀 배당 재원(추정)",
    "const pool=pl.v;  // 실제 배당할 금액(만원). 빈칸=null(미확정·보류), 명시적 0=0. 낙찰가에서 1% 등을 자동으로 빼지 않아요", 'pool');
  s = once(s, "// 1/2 한도: 주택가액 = 실제 배당할 금액(낙찰대금+보증금 이자 등−집행비용, 대법원 2001다8974). 여기서는 배당 재원 추정(낙찰가×0.99)의 절반 — 추정이에요.",
    "// 1/2 한도: 주택가액 = 실제 배당할 금액(낙찰대금+보증금 이자 등−집행비용, 대법원 2001다8974) = 사용자가 확인해 넣은 pool의 절반. 토지·건물 재원 분리는 미구현(HOLD 안내).", 'cmt');
  s = once(s, "if(pool==null){notes.push('nobid');hold.push('bid')}",
    "if(pool==null){notes.push('nopool');hold.push('pool')}", 'hold');
  s = once(s, "'cap','pay','bid','sen'].map(k=>t[k]", "'cap','pay','bid','pool','sen'].map(k=>t[k]", 'sig');
  s = once(s, "'sen','bid','small-basis'", "'sen','pool','small-basis'", 'next');
  // ── 화면 (슬롯7 승인 후에만 적용) ──
  s = once(s, "bid:v('ar-bid')||v('au-bidv'),sen:v('ar-sen')}}", "bid:v('ar-bid')||v('au-bidv'),pool:v('ar-pool'),sen:v('ar-sen')}}", 'in');
  s = once(s, "auF('ar-bid','예상 낙찰가 (만원)',auIn('ar-bid','number','비우면 위 계산기 입찰가'),'배당 재원을 어림하는 데 써요.')+",
    "auF('ar-bid','예상 낙찰가 (만원, 참고)',auIn('ar-bid','number','비우면 위 계산기 입찰가'),'참고용이에요. 배당 금액 계산에는 쓰지 않아요.')+\n    auF('ar-pool','실제 배당할 금액 (만원)',auIn('ar-pool','number','모르면 비움 · 0이면 0 입력'),'매각대금에 입찰보증금 이자·몰수금 등을 더하고 집행비용을 뺀 금액이에요(대법원 2001다8974). 낙찰 뒤 배당표에서 확인해요. 모르면 비워 두세요(미확정으로 보고 최우선변제·인수금액을 확정하지 않아요). 0으로 보지 않아요.')+", 'field');
  s = once(s, "bid:'ar-bid',sen:'ar-sen',", "bid:'ar-bid',pool:'ar-pool',sen:'ar-sen',", 'errid');
  s = once(s, "bid:'예상 낙찰가',sen:", "bid:'예상 낙찰가',pool:'실제 배당할 금액(배당표 확인)',sen:", 'hold-txt');
  s = once(s, "bid:['예상 낙찰가 넣기','',  'ar-bid'],", "bid:['예상 낙찰가 넣기','',  'ar-bid'],pool:['실제 배당할 금액 확인하기','배당표·법원 경매계(집행비용·이자 반영)','ar-pool'],", 'next-txt');
  s = once(s, "!!(t.cap!=null),!!t.bid,!!t.sen]", "!!(t.cap!=null),!!t.pool,!!t.sen]", 'progress');
  s = once(s, "nobid:()=>'예상 낙찰가를 넣으면 배당 금액을 추정해요',", "nopool:()=>'실제 배당할 금액을 넣기 전에는 배당 금액·인수금액을 확정하지 않아요(낙찰가에서 비용을 자동으로 빼지 않아요)',", 'note');
  s = once(s, "배당할 금액을 낙찰가의 99%로 어림해 그 절반까지만 계산했어요(추정).", "넣어 주신 실제 배당할 금액의 절반까지만 계산했어요.", 'half');
  s = once(s, "예상 낙찰가를 넣으면 최우선변제 추정액을 계산해요", "실제 배당할 금액을 넣으면 최우선변제 추정액을 계산해요", 'nobid2');
  return s;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2]) {
  const src = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8');
  writeFileSync(process.argv[2], applyPoolPatch(src));
  console.log('패치본 저장:', process.argv[2]);
}
