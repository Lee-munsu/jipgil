"""Review-only geocoding of verified official addresses."""
import argparse
import csv
import json
import os
import time
import urllib.parse
import urllib.request
import urllib.error

def run(source, output, limit):
    key = os.environ.get("KAKAO_REST_API_KEY")
    if not key:
        raise SystemExit("Missing KAKAO_REST_API_KEY")
    with open(source, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        fields = list(reader.fieldnames or [])
        if not {"project_id", "address", "address_source"}.issubset(fields):
            raise SystemExit("Required columns: project_id,address,address_source")
        rows = list(reader)
    for field in ("latitude", "longitude", "coordinate_source", "review_status"):
        if field not in fields:
            fields.append(field)
    calls = 0
    for row in rows:
        if row.get("latitude") or row.get("longitude"):
            row["review_status"] = "existing_coordinate_review"
            continue
        if not row.get("address", "").strip() or not row.get("address_source", "").strip():
            row["review_status"] = "missing_verified_address"
            continue
        if calls >= limit:
            row["review_status"] = "deferred"
            continue
        url = "https://dapi.kakao.com/v2/local/search/address.json?" + urllib.parse.urlencode({"query": row["address"], "analyze_type": "exact"})
        request = urllib.request.Request(url, headers={"Authorization": "KakaoAK " + key})
        calls += 1
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                result = json.load(response)
            docs = result.get("documents", [])
            if len(docs) != 1 or result.get("meta", {}).get("total_count") != 1:
                row["review_status"] = "ambiguous_or_missing"
                if calls < limit:
                    fallback = "https://dapi.kakao.com/v2/local/search/address.json?" + urllib.parse.urlencode({"query": row["address"], "analyze_type": "similar"})
                    calls += 1
                    time.sleep(0.2)
                    with urllib.request.urlopen(urllib.request.Request(fallback, headers={"Authorization": "KakaoAK " + key}), timeout=20) as response:
                        alternative = json.load(response)
                    total = alternative.get("meta", {}).get("total_count", 0)
                    row["review_status"] = "similar_candidate_review" if total == 1 else ("similar_multiple_review" if total > 1 else "address_source_recheck")
                continue
            lat, lon = float(docs[0]["y"]), float(docs[0]["x"])
            if not (32 <= lat <= 39 and 124 <= lon <= 132):
                row["review_status"] = "outside_expected_bounds"
                continue
            row.update(latitude=str(lat), longitude=str(lon), coordinate_source="Kakao Local API", review_status="candidate_manual_review")
        except urllib.error.HTTPError as exc:
            row["review_status"] = "http_" + str(exc.code)
            if exc.code in (401, 403, 429):
                limit = calls
        except (OSError, ValueError, KeyError):
            row["review_status"] = "request_or_response_error"
        finally:
            time.sleep(0.2)
    with open(output, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("output")
    parser.add_argument("--limit", type=int, default=50)
    args = parser.parse_args()
    if args.limit < 0 or os.path.abspath(args.source) == os.path.abspath(args.output):
        parser.error("Use a nonnegative limit and a separate output file")
    run(args.source, args.output, args.limit)
