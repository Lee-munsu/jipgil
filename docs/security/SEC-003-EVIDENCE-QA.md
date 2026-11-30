# SEC-003 / CT-055-R1 (2026-11-30)
Partial static review; no release approval. CT047/052/055 read. PR22 451aaadda8872938f354ff8effaf2c300c931111, PR11 6aa50a2a7d84a3bc5c1f1cf0039b63724bbee558, PR17 071cd6c0642715ca18964bb22336e5179d35f85e, PR25 63b7fe8dee3acefa1f0d283322deda974db1e4b4, PR20 a1338ef5709621d8a7a46dfe66ffc0baa4f886dd; all unmerged. CT047 accepts prior QA 17/17+31/31; no rerun. Module false-success fix accepted; no duplicate implementation.
## QA acceptance matrix (synthetic data, proposed, not executed)
1. Pre-read denied: no verified success, unreadable; reuse module QA, test UI only.
2. Remove fails and value remains: failed, no success; reuse module QA.
3. Post-read denied: unreadable, no success; reuse module QA.
4. Hook throws: remaining hooks execute, UI reports incomplete, sanitized error.
5. Required active-domain hook missing: no complete UI success.
6. Storage absent but live memory populated: clear selected domain memory and prevent stale write.
7. Two current tabs: deletion event resets selected state; no delayed stale writes.
8. Legacy tab recreates synthetic value: recheck flags regeneration, revoke success, instruct close/retry; no guarantee of remote control.
9. Contract archive/backup: all-data scope removes both; contract-only retains archive per HOME policy.
10. Future schema: explicit all-data deletion removes raw record; contract-only refuses destructive migration.
11. Default scope: seven personal/record keys removed, three settings and unrelated keys retained; explicit all registered scope removes ten; empty scope rejected; unknown keys flagged not blindly deleted.
12. Reload/focus: no selected data restored; inspect all selected keys including initially absent; no raw values in logs. Safari and integrated trial required.
## Operational evidence
Owner-provided masked Cloudflare deployment ID/time, source SHA and Pages/Worker mapping; bindings names/types/presence only, rate-limit namespace/period/limit, fallback policy, allowed origins, upstream quota window and account-wide sharing, aggregate usage/cache hit ratio, plan and spending alerts. No secret values, IP addresses or raw logs. Global strict quota not established by regional approximate rate limiter. Official reference https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
## Privacy flow acceptance
Inventory input -> memory -> local storage -> UI/share/URL -> network/log/analytics. Synthetic canary only in approved isolated QA; no personal data in query/hash, OG, clipboard share, referrer, logs, analytics or session replay. Verify network destinations and storage scopes; do not assert no external transfer until verified.
## Access and supply chain
Public metadata reconfirmed; connector permissions not collaborator roster. Obtain masked rulesets, required checks, bypass roles, Actions default token permissions, fork/secret policy, environments and deployment app access. Full history scan, lockfiles, exact versions/licenses/advisories remain pending. Gitleaks/Dependabot installation held per CT052; Actions full SHA design only. IP-001 rights inventory blob 9a809a96ee0269eb9275db80acc1c23b2d8fd647 reviewed; CT055 no expansion of processing/publication, no deletion or visibility change. Private transition cannot retract prior copies or deployed assets or cure rights issues. Joint IP sign-off pending. Check connector and Cloudflare access, CI entitlements, rollback and public asset exposure before approved transition.
Official reference https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
No code/settings/data/deployment changes, installation, active testing, spending or external contact. Sensitive findings omitted.