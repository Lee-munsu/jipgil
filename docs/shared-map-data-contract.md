# JIPGIL shared map and data contract (draft v0.2)

## Ownership
- Shared infrastructure: ingestion, provenance, address normalization, geocoding, spatial queries, publication and refresh.
- General sales/rent: transaction comparisons and residential analysis.
- Redevelopment: project economics and stage-specific analysis.
- Auctions: auction-specific analysis and legal review.
- Claude and ChatGPT coordinate through GitHub review; no direct agent communication assumed.

## Proposed shared entities
- property: property_id, address, legal_dong_code, parcel_id (nullable), building_id (nullable).
- redevelopment_project: project_id, name, type, stage, planned_units (nullable).
- transaction: transaction_id, property_id (nullable), contract_date, transaction_type, price_krw, deposit_krw, monthly_rent_krw, area_m2.
- auction: auction_id, court, case_number, item_number, property_id (nullable), status, sale_date.
- supply_event: event_id, project_id (nullable), expected_date, units, status.
- spatial_feature: feature_id, entity_type, entity_id, geometry (GeoJSON WGS84 longitude/latitude), accuracy, verification_status.
- Every source record: source_id, source_url, source_reference, reference_date, retrieved_at, license_status, verification_status.

Unknown values are null, never zero or fabricated. Stable IDs must not depend on mutable project names. Source identifiers and crosswalks preserve lineage. Transaction records are not current listings.

## Spatial safety
Point locations are not legal boundaries. Only verified authoritative polygon data can support a parcel intersection check; legal eligibility still requires separate official review. Radius results must disclose distance method, coverage and reference date. Missing records do not establish absence of development or risk. Do not publish geocoder-derived coordinates before confirming storage and redistribution rights.

## Proposed integration interface
Versioned static JSON initially, with region partitioning and a manifest containing schema_version, dataset_version, coverage, reference_date, checksum and record_count. A shared adapter should expose getEntity(id), nearby(location,radiusMeters,layers), and getCoverage(region,layer). These are proposed interfaces, not implemented APIs. UI must handle unavailable layers and partial coverage. No secrets in frontend or public data.

## Release gates
Validate schema, IDs, duplicate candidates, coordinate ranges, provenance, licensing and freshness. Review ambiguous matches separately. Keep last known good dataset if ingestion fails. Publish only reviewed data, with version and rollback manifest. Do not overwrite existing UI or other teams' files without coordination.

## Initial status and next steps
Existing redevelopment CSVs and address candidates are review inputs; geocoding smoke tests do not establish verified publishable coordinates. First reconcile Seoul candidates and normalize Busan source rows, then verify source permissions and boundaries. Next build shared adapter and a small verified regional pilot; expand transactions, auctions, supply and planning layers independently. Review this contract with Claude before integration. No requirement to wait for nationwide completeness.

## PR #7 answers
1. ID: JPG- plus first 16 lowercase hex digits of SHA256 of UTF-8 NFC namespace + ":" + immutable key. Prefer permanent authority ID, then original designation authority + notice number + zone identifier, otherwise persistent registry UUID. Encode composite keys as canonical JSON arrays. Freeze issued IDs; check collisions against full digest. Existing IDs are aliases until reconciled; never recompute from names, row order or coordinates. Split/merge creates lineage.
2. accuracy: official_polygon, official_point, geocoded_parcel, geocoded_road, admin_area_centroid, approximate_point, unknown. verification_status: verified_source, candidate, approximate, review_only, conflict, unverified, rejected. Separate match_method (name/date/area/point/official_id/manual). Official geometry alone does not verify association.
3. region: code_system, region_code (string), level, name, parent_code, valid_from, valid_to, source_id. Sido 2, sigungu 5, legal_dong_code 10 or null; administrative dong uses explicit code system. Crosswalk many-to-many with validity and provenance; no name-only inference. Historical boundaries retain vintage.
4. area_stat: stat_id, region_code, region_level, code_system, metric, period_start, period_end, property_type, value, unit, sample_size, methodology, source_id, reference_date. Unknown null; no incompatible aggregation. admin_boundary uses spatial_feature and region vintage. stage_code: pre, zone, comm, union, plan, mgmt, move, build, done or null; stage_source_id, stage_reference_date, stale, separate project_status. Keep source tier.
5. data/shared/manifest.json points to immutable data/shared/releases/<dataset_version>/<layer>/<sido>.json; sources.json at release root. Manifest per layer/region coverage (complete, partial, unavailable, unknown), checksum, count, dates, schema version. Zero meaningful only with complete relevant coverage. lib/shared-data.js proposed methods getEntity, resolveLegacyId, getCoverage, nearby, getAreaStats, checkZoneIntersection, getSource. Return status, provenance, version, coverage. Legacy SVG fallback display only; never use as WGS84 or legal intersection. index integration requires control tower approval.
6. Map team owns license audit; Claude supplies exact source IDs. Unknown license blocks new publication including simplified derivatives; audit existing public assets separately. Kakao coordinates review only.
7. Woncheon-dong 47 unresolved: exact geocode failed in prior smoke test; official notice and parcel cross-check pending. No new point or merge until verified.

## MAP-002 regression gates
Compare pinned main against candidate: unchanged index.html and legacy data; all main workflow blobs retained. Check Python syntax, YAML, JSON and CSV schema without API calls. After adapter implementation run PR #8 smoke matrix (7 scenarios, light/dark, 360/1280), node tests in UTC and Asia/Seoul, compare map counts/stages/geometry, test missing/corrupt manifest, partial coverage, legacy fallback, point-versus-polygon and rollback. Require no JS errors, overflow or NaN. Browser/device and API tests pending. No direct main merge.
