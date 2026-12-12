import os
from dotenv import load_dotenv
from business_time import today_ist
import firebase_admin
from firebase_admin import credentials, firestore

load_dotenv()
_sa_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or "serviceAccountKey.json"
cred = credentials.Certificate(_sa_path)
firebase_admin.initialize_app(cred)
db = firestore.client()

import time

_festival_cache = {"dates": None, "fetched_at": 0}
CACHE_SECONDS = 300  # 5 minute tak dubara Firestore call nahi karega


def _festival_dates():
    """
    config/festivals document se dates padhta hai (Firestore), 5 min tak cache rakhta hai.
    Ab ye register.js wali list se alag se maintain nahi karni — ek hi jagah (Firestore) se aati hai.
    """
    now = time.time()
    if _festival_cache["dates"] is None or now - _festival_cache["fetched_at"] > CACHE_SECONDS:
        doc = db.collection("config").document("festivals").get()
        _festival_cache["dates"] = doc.to_dict().get("dates", []) if doc.exists else []
        _festival_cache["fetched_at"] = now
    return _festival_cache["dates"]


def _fmt_hour(h):
    return f"{(h % 12) or 12} {'AM' if h % 24 < 12 else 'PM'}"


def _slot_hours(date_str):
    """register.js ke getSlots() jaisa hi: (slot prefix, slot start hours)"""
    if date_str in _festival_dates():
        return "f", list(range(7, 24)) + [0, 1]
    summer = 4 <= int(date_str.split("-")[1]) <= 9  # Apr-Sep summer, baaki winter
    return "n", list(range(5, 11)) + list(range(16 if summer else 15, 20))


DEFAULT_SLOT_CAPACITY = 370  # register.js jitni capacity naye slot doc mein deta hai, wahi yahan default


def get_slot_status(date_str):
    """
    Ek date ke liye saare slots ka booking status aur time nikalta hai.
    date_str format: "YYYY-MM-DD"

    IMPORTANT: Jab tak kisi slot pe pehli booking nahi hoti, uska Firestore
    document hi nahi banta. Isliye missing document ka matlab "slot available
    nahi" NAHI hai — matlab "abhi tak koi booking nahi hui, poori capacity
    khaali hai". Isliye expected slots ki poori list se shuru karke, jinka
    document nahi mila unhe booked=0 ke saath fill karte hain.
    """
    prefix, hours = _slot_hours(date_str)
    times = {f"{prefix}_slot{i + 1}": f"{_fmt_hour(h)} - {_fmt_hour(h + 1)}" for i, h in enumerate(hours)}
    expected_slot_ids = list(times.keys())

    query = db.collection('slots').order_by('__name__').start_at([date_str]).end_at([date_str + '\uf8ff'])
    found = {}
    for doc in query.stream():
        slot_id = doc.id.replace(f"{date_str}_", "")
        data = doc.to_dict()
        found[slot_id] = {
            "slot_id": slot_id,
            "time": times.get(slot_id),
            "booked": data.get("bookedCount", 0),
            "capacity": data.get("onlineCapacity", int(data.get("capacity", 784 if prefix == "f" else 370) * 0.65))
        }

    results = []
    for slot_id in expected_slot_ids:
        if slot_id in found:
            results.append(found[slot_id])
        else:
            # Document nahi bana abhi tak -> koi booking nahi hui, poori capacity khaali
            results.append({
                "slot_id": slot_id,
                "time": times.get(slot_id),
                "booked": 0,
                "capacity": int((784 if prefix == "f" else 370) * 0.65)
            })

    return results


def get_temple_timings(date_str):
    """
    Ek date pe Yatra Sahayak ke darshan/booking slots ka time (kab se kab tak) batata hai.
    Mandir ki timings ke sawaal ke liye yahi use karo.
    date_str format: "YYYY-MM-DD"
    """
    prefix, hours = _slot_hours(date_str)
    if prefix == "f":
        return (f"{date_str} festival day hai: darshan slots {_fmt_hour(7)} se raat {_fmt_hour(2)} tak, "
                f"1-1 ghante ke {len(hours)} slots.")
    return (f"{date_str} normal day hai: darshan slots {_fmt_hour(5)} se {_fmt_hour(11)} tak (subah) "
            f"aur {_fmt_hour(hours[6])} se {_fmt_hour(20)} tak (shaam), 1-1 ghante ke {len(hours)} slots.")


def is_festival_day(date_str):
    """
    Check karta hai ki di gayi date festival day hai ya normal day.
    date_str format: "YYYY-MM-DD"
    """
    return "Festival day hai" if date_str in _festival_dates() else "Normal day hai"


def get_festival_dates():
    """System mein registered saare festival days ki list deta hai."""
    return {"festival_dates": _festival_dates()}


def get_family_booking(family_code):
    """
    Ek family code se unki saari bookings (date, slot, status) nikalta hai.
    family_code: family ka unique code, jaise "44TJ2M"
    """
    doc = db.collection('families').document(family_code.upper()).get()
    if not doc.exists:
        return "Ye family code nahi mila."

    data = doc.to_dict()
    bookings = data.get('bookings', [])
    if not bookings:
        return f"{data.get('familyName', 'Family')} ki koi booking nahi hai."

    return {
        "familyName": data.get("familyName"),
        "bookings": [{"visitDate": b.get("visitDate"), "slotId": b.get("slotId"), "status": b.get("status")}
                     for b in bookings]
    }


if __name__ == "__main__":
    import sys
    from datetime import date

    # Default: aaj ki date. Date aur family code command se do, code mein nahi likhna.
    date_str = sys.argv[1] if len(sys.argv) > 1 else today_ist()

    print("Date:", date_str)
    print(is_festival_day(date_str))
    print(get_temple_timings(date_str))
    print(get_slot_status(date_str))

    if len(sys.argv) > 2:
        print(get_family_booking(sys.argv[2]))