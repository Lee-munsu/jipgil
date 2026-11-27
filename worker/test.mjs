// 로컬 테스트: node worker/test.mjs
import { parseItems, summarize, recentMonths, parseRentItems, summarizeRent } from './src/index.js';

const xml = `<response><header><resultCode>000</resultCode></header><body><items>
<item><aptNm>래미안A</aptNm><umdNm>망원동</umdNm><dealAmount>  130,000</dealAmount><excluUseAr>84.97</excluUseAr><buildYear>2018</buildYear><dealYear>2026</dealYear><dealMonth>10</dealMonth><cdealType></cdealType></item>
<item><aptNm>래미안A</aptNm><umdNm>망원동</umdNm><dealAmount>140,000</dealAmount><excluUseAr>84.5</excluUseAr><buildYear>2018</buildYear><dealYear>2026</dealYear><dealMonth>9</dealMonth></item>
<item><aptNm>구축B</aptNm><umdNm>성산동</umdNm><dealAmount>90,000</dealAmount><excluUseAr>59.9</excluUseAr><buildYear>1998</buildYear><dealYear>2026</dealYear><dealMonth>10</dealMonth></item>
<item><aptNm>해제C</aptNm><umdNm>성산동</umdNm><dealAmount>99,000</dealAmount><excluUseAr>59.9</excluUseAr><buildYear>2010</buildYear><dealYear>2026</dealYear><dealMonth>10</dealMonth><cdealType>O</cdealType></item>
</items><totalCount>4</totalCount></body></response>`;

const t = parseItems(xml);
console.assert(t.length === 3, '해제 거래 제외');
const s = summarize(t, { lawd: '11440', months: 6, from: '202606', to: '202611' });
console.assert(s.grid['84'].new.avg === 135000 && s.grid['84'].new.n === 2, '84㎡ 신축 평균');
console.assert(s.grid['59'].old.avg === 90000, '59㎡ 20년 초과');
console.assert(s.grid.all.any.n === 3, '전체 건수');
console.assert(s.top[0].name === '래미안A', '84㎡ 최고가 단지');
console.assert(JSON.stringify(recentMonths(3, new Date(Date.UTC(2026, 0, 15)))) === '["202601","202512","202511"]', '연도 넘김');
console.log('OK', JSON.stringify(s.grid));

const rx = `<response><body><items>
<item><aptNm>A</aptNm><umdNm>망원동</umdNm><deposit>50,000</deposit><monthlyRent>0</monthlyRent><excluUseAr>84.9</excluUseAr><buildYear>2018</buildYear><dealYear>2026</dealYear><dealMonth>10</dealMonth><contractType>신규</contractType></item>
<item><aptNm>A</aptNm><umdNm>망원동</umdNm><deposit>60,000</deposit><monthlyRent>0</monthlyRent><excluUseAr>84.5</excluUseAr><buildYear>2018</buildYear><dealYear>2026</dealYear><dealMonth>9</dealMonth></item>
<item><aptNm>B</aptNm><umdNm>성산동</umdNm><deposit>10,000</deposit><monthlyRent>120</monthlyRent><excluUseAr>59.9</excluUseAr><buildYear>1998</buildYear><dealYear>2026</dealYear><dealMonth>10</dealMonth></item>
</items><totalCount>3</totalCount></body></response>`;
const rr = summarizeRent(parseRentItems(rx), { lawd: '11440', months: 3 });
console.assert(rr.jeonse['84'].new.dep === 55000 && rr.jeonse['84'].new.n === 2, '전세 84 신축');
console.assert(rr.monthly['59'].old.rent === 120 && rr.monthly['59'].old.dep === 10000, '월세 59 구축');
console.assert(rr.monthlyShare === 33.3, '월세 비중');
console.log('RENT OK', JSON.stringify(rr.monthly));
