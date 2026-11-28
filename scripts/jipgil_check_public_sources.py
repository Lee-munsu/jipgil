"""Monitor public source pages for changes; no authentication required."""
import hashlib
import json
import urllib.request
from pathlib import Path
from datetime import datetime, timezone

SOURCES = {
    "seoul": "https://data.seoul.go.kr/dataList/OA-22856/L/1/datasetView.do",
    "busan_october_2026": "https://dynamice.busan.go.kr/view.do?no=285&ntt_id=20920&pgMode=view",
}
def main():
    report = {}
    for name, url in SOURCES.items():
        try:
            req = urllib.request.Request(url, headers={"User-Agent":"Jipgil-public-data-check/1.0"})
            with urllib.request.urlopen(req, timeout=30) as response:
                raw = response.read(5000001)
                if len(raw) > 5000000:
                    raise ValueError("Page exceeds limit")
            report[name] = {"url":url,"sha256":hashlib.sha256(raw).hexdigest(),"status":"page_retrieved"}
        except Exception as exc:
            report[name] = {"url":url,"status":"failed","error_type":type(exc).__name__}
    Path("source-check.json").write_text(json.dumps({"checked_at":datetime.now(timezone.utc).isoformat(),"sources":report},ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(report,ensure_ascii=False))
    if any(x["status"] == "failed" for x in report.values()):
        raise SystemExit(1)
if __name__ == "__main__":
    main()
