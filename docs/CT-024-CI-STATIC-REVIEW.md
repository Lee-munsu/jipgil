# CT-024 — CI static review and release checklist
2026-11-30. Reviewed PR11 files diff, head d340f56 (previously observed). No code execution or merge.
- .github/workflows/jipgil-tests.yml now fails if glob tests/e2e/*_dom.py has zero files; loop preserves failure via rc and pipefail. This addresses missing-file case, not proof of nonzero scenarios inside each file.
- unit UTC/KST, e2e offline, aggregate all requires both success. Live API workflow manual and separate.
- Additional static review: smoke.py --only unknown name can select zero scenarios and exit 0; default CI does not pass --only, so this is a local/manual guard gap, not evidence current CI falsely passed. Missing baseline keys can skip page-count comparison. features.py extreme inputs check bad text and JS errors but do not establish semantic rejection; empty field selection could yield zero cases. Loan oracle uses same loanrules assumptions and is not independent legal validation.
## QA handoff
1 Verify latest SHA and CI runs; deliberate missing DOM glob and deliberately failing DOM file on isolated test branch; never alter main.
2 Verify each domain runner reports positive case count and fails on zero; reject unknown --only selections and missing expected baseline entries when appropriate.
3 Distinguish known/pending from pass, and semantic invalid input from no NaN.
4 Preserve prior QA evidence and rerun changed scope, then final trial integration.
5 User approval before #8 then #11 merge/retarget as appropriate; confirm main CI and required jipgil-tests (all) protection, no bypass/force/delete as applicable. Check deployment trigger before merge.
## Scope
Static diff only, not independent QA. No code, workflow, settings, production or main changes. Existing INT/QA assignments continue; add these as deltas, not duplicate assignments.
