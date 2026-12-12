from business_time import today_ist
import sys
from datetime import date
from agent_tools import db  # existing Firebase connection


def _slot_order(slot_id):  # n_slot2 ko n_slot10 se pehle rakhne ke liye
    prefix, _, num = slot_id.rpartition("slot")
    return (prefix, int(num)) if num.isdigit() else (slot_id, 0)


def get_bookings_summary(date_str):
    """
    Ek date ke saare slots ki bookings, slot-wise grouped.
    Firestore array-of-maps pe seedha query nahi ho sakti, isliye
    families padh ke filter karte hain.
    """
    by_slot = {}
    for doc in db.collection("families").stream():
        f = doc.to_dict()
        for b in f.get("bookings", []):
            if b.get("visitDate") == date_str:
                by_slot.setdefault(b.get("slotId"), []).append((doc.id, f, b))

    slots_out = []
    total_confirmed_members = 0
    for slot_id in sorted(by_slot, key=_slot_order):
        families_out = []
        for code, f, b in by_slot[slot_id]:
            members = f.get("members", [])
            if b.get("status") == "confirmed":
                total_confirmed_members += len(members)
            families_out.append({
                "code": code,
                "family_name": f.get("familyName"),
                "lead_phone": f.get("leadPhone"),
                "status": b.get("status"),
                "member_count": len(members),
            })
        slots_out.append({"slot_id": slot_id, "families": families_out})

    slot_total = sum(d.to_dict().get("bookedCount", 0)
                      for d in db.collection("slots").stream() if d.id.startswith(date_str + "_"))

    return {
        "date": date_str,
        "slots": slots_out,
        "confirmed_members_from_families": total_confirmed_members,
        "slots_booked_count_total": slot_total,
    }


if __name__ == "__main__":
    # Default: aaj ki date. Kisi aur date ke liye: python show_bookings.py 2026-09-21
    date_str = sys.argv[1] if len(sys.argv) > 1 else today_ist()
    summary = get_bookings_summary(date_str)

    print("Date:", summary["date"])
    if not summary["slots"]:
        sys.exit("Is date ki koi booking nahi hai.")

    for slot in summary["slots"]:
        print(f"\n=== {slot['slot_id']} ===")
        for fam in slot["families"]:
            print(f"{fam['code']} | {fam['family_name']} | {fam['lead_phone']} | "
                  f"{fam['status']} | {fam['member_count']} members")

    print(f"\nConfirmed log (families se): {summary['confirmed_members_from_families']}")
    print(f"Slots ka bookedCount total : {summary['slots_booked_count_total']}")
