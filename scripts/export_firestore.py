"""
export_firestore.py — Firestore se saara data export karta hai JSON files mein.

WHY: MERN migration ke liye sabse pehle Firestore ka full snapshot chahiye.
     Ye script collections discover karti hai aur sabko data-export/ mein save karti hai.
     Timestamps ISO strings mein convert hoti hain. Personal data mask NAHI kiya —
     migration ke liye full data chahiye. data-export/ gitignored hai.

USAGE:
    python scripts/export_firestore.py

OUTPUT:
    data-export/slots.json
    data-export/families.json
    data-export/config.json
    data-export/<any other collection>.json
    data-export/export.log  (sirf counts, koi PII nahi)
"""

import json
import os
import sys
from pathlib import Path
from datetime import datetime

# --- Project root se serviceAccountKey.json aur .env load karo ---
project_root = Path(__file__).parent.parent
sys.path.insert(0, str(project_root))

try:
    from dotenv import load_dotenv
    load_dotenv(project_root / ".env")
except ImportError:
    pass  # dotenv optional hai — env vars seedha milenge toh chalega

import firebase_admin
from firebase_admin import credentials, firestore

# Firebase service account path from env (fallback: serviceAccountKey.json in project root, gitignored)
sa_env = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
key_path = Path(sa_env) if sa_env and Path(sa_env).is_absolute() else (project_root / (sa_env or "serviceAccountKey.json"))
if not key_path.exists():
    print(f"[ERROR] Firebase service account JSON nahi mili: {key_path}", file=sys.stderr)
    sys.exit(1)

cred = credentials.Certificate(str(key_path))
firebase_admin.initialize_app(cred)
db = firestore.client()

OUTPUT_DIR = project_root / "data-export"
OUTPUT_DIR.mkdir(exist_ok=True)

LOG_LINES = []


def serialize_value(v):
    """Firestore timestamps aur special types ko JSON-safe banao."""
    if hasattr(v, "isoformat"):          # datetime / DatetimeWithNanoseconds
        return v.isoformat()
    if isinstance(v, dict):
        return {k: serialize_value(val) for k, val in v.items()}
    if isinstance(v, list):
        return [serialize_value(x) for x in v]
    return v


def export_collection(col_ref):
    """
    Ek collection ke saare documents export karo.
    Returns: {doc_id: data_dict} dictionary
    """
    docs = {}
    for doc in col_ref.stream():
        raw = doc.to_dict() or {}
        docs[doc.id] = serialize_value(raw)
    return docs


def main():
    print("[export_firestore] Firestore collections discover kar raha hai...")

    # Discover all top-level collections
    collections = list(db.collections())
    if not collections:
        print("[WARN] Koi collection nahi mili — Firestore empty hai ya permissions nahi hain.")

    total_counts = {}

    for col in collections:
        col_name = col.id
        print(f"  Exporting collection: {col_name} ...", end=" ", flush=True)

        try:
            data = export_collection(col)
            count = len(data)
            total_counts[col_name] = count

            out_path = OUTPUT_DIR / f"{col_name}.json"
            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)

            print(f"{count} documents → {out_path.name}")
            LOG_LINES.append(f"{col_name}: {count} documents")
        except Exception as e:
            print(f"ERROR: {e}")
            LOG_LINES.append(f"{col_name}: ERROR — {e}")

    # Write export.log (counts only, no PII)
    log_path = OUTPUT_DIR / "export.log"
    with open(log_path, "w", encoding="utf-8") as f:
        f.write(f"Firestore export — {datetime.utcnow().isoformat()}Z\n")
        f.write("=" * 50 + "\n")
        for line in LOG_LINES:
            f.write(line + "\n")
        f.write("=" * 50 + "\n")
        f.write(f"Total collections: {len(total_counts)}\n")
        f.write(f"Total documents: {sum(total_counts.values())}\n")

    print(f"\n[export_firestore] Export complete.")
    print(f"  Collections exported: {len(total_counts)}")
    for col_name, count in total_counts.items():
        print(f"    {col_name}: {count} docs")
    print(f"  Log written to: {log_path}")
    print(f"\n  NOTE: data-export/ is gitignored — raw data stays local only.")


if __name__ == "__main__":
    main()
