# export_sample.py — har collection ke kuch docs ko masked JSON mein dump karta hai
import os
import json
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, firestore

load_dotenv()
# Key path read from env (or local serviceAccountKey.json); never commit key files
_sa_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or "serviceAccountKey.json"
cred = credentials.Certificate(_sa_path)
firebase_admin.initialize_app(cred)
db = firestore.client()

MASK_KEYS = {"leadPhone", "name", "familyName"}  # personal data chhupane wali fields

def mask(v, key=None):
    if isinstance(v, dict):                      # nested map -> andar tak jao
        return {k: mask(x, k) for k, x in v.items()}
    if isinstance(v, list):                      # members/bookings arrays
        return [mask(x, key) for x in v]
    if key in MASK_KEYS and isinstance(v, str):  # "Sharma" -> "S***"
        return v[:1] + "***"
    if hasattr(v, "isoformat"):                  # Firestore timestamp -> string
        return v.isoformat()
    return v

out = {}
for col in ["slots", "families", "config"]:
    docs = db.collection(col).limit(5).stream()
    out[col] = {d.id: mask(d.to_dict()) for d in docs}

with open("schema_sample.json", "w", encoding="utf-8") as f:
    json.dump(out, f, indent=2, ensure_ascii=False)
print("schema_sample.json ban gaya")