# CT-023 — CT-021/022 evidence handoff and acceptance gates
2026-11-30 KST. All 11 assignments delivered by user; four ChatGPT reports received, seven Claude reports pending. This document consolidates CT decisions, not a new release approval. Preserve existing work and CT-017 index slots. No main merge.
## Evidence register
- MAP: PR9 commit 9bd203f docs/CT-021-MAP-followup.md. R-ONE catalogue ID for jeonse unresolved; operational approval/terms and actual authenticated response pending. Region codes 0/16 verified. RTMS unit code comments only, official field document pending. User live report not independently reproduced.
- HOME: https://github.com/Lee-munsu/jipgil/issues/3#issuecomment-7265687683. DSR40 policy FAQ, latest exceptions pending; local stress final attachment/rate pending. Guri/Dongtan/Giheung designation 2026-07-05 through 2027-12-31, exact coverage and overlap required. Auction product-specific recognized value and regulatory cap separate; auction applicability of 6/4/2 cap pending. Actual assumed deposit tax basis conditional; old-law decision plus current law review.
- REDEV: https://github.com/Lee-munsu/jipgil/pull/16#issuecomment-7265709715. Art39/Decree37/Art72 evidence, historical transitions and Art77 unresolved. No automatic entitlement.
- AUC: https://github.com/Lee-munsu/jipgil/pull/20#issuecomment-7265690489. 2001다8974 actual distributable pool, 98다26002/98다46938 next-day effect, 2005다33039 registration before first commencement. Historical amounts/regions and already-opposable same-day fixed date unresolved.
## Acceptance matrix (requirements, not executed tests)
| Owner | Case | Expected |
|---|---|---|
| INT | null/expired/reversed validity; temporary missing end | hold, no silent extension or release |
| INT | zero DOM scenarios | CI fails |
| HOME/INT | total debt threshold vs credit stress threshold | independent conditions; missing exceptions hold |
| HOME/MAP | permit end 2026-12-31 vs additional 2027-12-31 | separate records, overlap not erased |
| AUC/INT | bid 14억, market 16억 | never infer cap from bid; auction applicability/recognized value missing => hold |
| AUC/INT | 15/25억 exact and just above | only verified applicable rule: 6/4/2 bands; otherwise hold |
| AUC/INT | bid 5.8억 + actual assumed 0.5억 | conditional general tax base 6.3억, rate recalculated 1.2%, tax 756만원 before other taxes |
| AUC/INT | 6/9억 exact and adjacent | general rate continuous, statutory rounding separately verified |
| AUC | deposit already paid / debt extinguished / loan principal | no duplicate expense; loan financing separate |
| AUC | bid 2000만원, confirmed pool 1980만원 | half cap 990만원; bid alone cannot establish legal cap |
| AUC | multiple collateral vintages / unknown historical region | hold; no extinguishment-date substitution |
| AUC | same-day possession/registration/fixed date vs mortgage | next-day effect case separated; already-opposable same-day unresolved hold |
| AUC | leasehold registration application vs completion | automatic distribution only verified qualifying completion before first commencement; small tenant eligibility independent |
| AUC | multiple tenants / household grouping | no automatic aggregate until sufficient verified inputs |
| REDEV | regulated null / missing approval date or source | hold |
| REDEV | verified nonregulated | Art39 restriction not applicable only; entitlement hold |
| REDEV | exception claimed without evidence | exception review, not approval |
| REDEV | pre-designation contract vs permit application | distinct evidence dates |
| REDEV | stage data without source/date | assumption/unknown, not verified |
| MAP | missing rent/deposit vs explicit zero | unknown separate; no false jeonse classification |
| MAP | raw page count vs parsed count, page cap | completeness partial/unknown; no misleading full average |
| MAP | KST month boundary | contract month correct; current month mutable |
| MAP | official sale/rent week mismatch or missing cell | block apply; provenance per cell, no silent article substitution |
| MAP | unknown code / historical split | null, no name guessing; versioned crosswalk |
| MAP | region_profile | composition references only, dedupe project IDs; no legal determination |
## Handoff order
Claude01 common gates and ownership; Claude07 AUC P0; Claude06 REDEV P0; Claude04 MAP P1; Claude05 confirmed HOME wording/rev and reset hook; Claude02 QA exact stable SHA then changed SHA; Claude03 UX acceptance. Existing CT-022 assignments remain; consolidate deltas at next user-requested distribution, no duplicate tasks. QA can proceed on unchanged independent modules.
## Model budget
Prefer Sonnet for scoped implementation, tests, documentation, UX and data work; reserve Opus for cross-module architecture, difficult legal/financial logic review and complex merge conflicts. Model quality is not guaranteed equivalent. Use exact paths, SHA, acceptance cases, concise reports and GitHub evidence; avoid repeated full repository scans and unchanged test reruns. No assumption about subscription quota multipliers.
## Release gates
User approval required for main merge and production deployment. #8/#11 first after independent QA, then main CI and branch protection. No actual tests or legal source re-verification performed in this consolidation. R-ONE key user action, never in chat/code. All unresolved rules remain hold. No new assignment transmitted by this document.
