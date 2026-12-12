"""Script to test festival API — run once only for Phase 0.3 quota check."""
import os, requests, sys
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).parent.parent / ".env")
key = os.getenv("FESTIVAL_API_KEY", "")
print(f"[Festival API] Key present: {bool(key)}")
resp = requests.get(
    "https://shubh.live/api/v1/panchang/festivals",
    headers={"X-API-Key": key},
    params={"lat": 27.4924, "lon": 77.6737, "year": 2026},
    timeout=20
)
print(f"[Festival API] Status: {resp.status_code}")
for h in ["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "Retry-After", "X-Request-Limit"]:
    if h in resp.headers:
        print(f"[Festival API] {h}: {resp.headers[h]}")
if resp.status_code == 200:
    data = resp.json()
    festivals = data.get("festivals", [])
    print(f"[Festival API] festivals count: {len(festivals)}")
    docs = data.get("docs") or data.get("documentation") or data.get("url")
    if docs:
        print(f"[Festival API] Docs ref: {docs}")
else:
    print(f"[Festival API] Error body: {resp.text[:300]}")
