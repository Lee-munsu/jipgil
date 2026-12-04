#!/usr/bin/env python3
"""data/regions.json의 시군구 코드로 실거래가 서버의 허용 목록을 worker/src/index.js 안에 다시 써요.

서버는 대시보드에 파일 하나를 붙여넣어 배포하므로, 목록은 따로 파일로 두지 않고
index.js의 `/* ==LAWD-START== */` ~ `/* ==LAWD-END== */` 사이에 넣어요.

화면은 regions.json에 있는 코드만 서버에 보내요. 서버는 이 목록에 없는 코드를 공공데이터포털에 묻지 않아요
(엉뚱한 코드로 호출량을 써 버리는 일을 막음). regions.json의 코드를 채우거나 바꾸면 이 스크립트를 다시 실행하세요.
tests/worker-guard.test.mjs가 두 파일이 맞는지 확인해요.

실행: python3 tools/worker_lawd_build.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main():
    regions = json.loads((ROOT / "data/regions.json").read_text(encoding="utf-8"))
    codes = sorted({g["code"] for gus in regions["regions"].values() for g in gus if g.get("code")})
    bad = [c for c in codes if not re.fullmatch(r"\d{5}", c)]
    if bad:
        raise SystemExit("5자리가 아닌 코드: " + ", ".join(bad))
    body = [f"// 자동 생성 구간: data/regions.json (asOf {regions.get('asOf', '?')}) 시군구 {len(codes)}곳. 직접 고치지 말고 tools/worker_lawd_build.py 실행",
            "const LAWD_CODES = new Set(["]
    for i in range(0, len(codes), 10):
        body.append("  " + ", ".join(f"'{c}'" for c in codes[i:i + 10]) + ",")
    body.append("]);")
    path = ROOT / "worker/src/index.js"
    src = path.read_text(encoding="utf-8")
    start, end = "/* ==LAWD-START== */", "/* ==LAWD-END== */"
    if src.count(start) != 1 or src.count(end) != 1:
        raise SystemExit("index.js에서 LAWD 표시 구간을 찾지 못했어요")
    a, b = src.index(start) + len(start), src.index(end)
    path.write_text(src[:a] + "\n" + "\n".join(body) + "\n" + src[b:], encoding="utf-8")
    print(f"worker/src/index.js 허용 목록: {len(codes)}곳")


if __name__ == "__main__":
    main()
