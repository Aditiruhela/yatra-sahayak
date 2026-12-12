import sys
from agent_tools import db  # existing Firebase connection

USAGE = "Use: python show_family.py FAMILYCODE   (ya)   python show_family.py all"


def show_family(code, f):
    members = f.get("members", [])
    print(f"\nFamily code: {code}")
    print(f"Family name: {f.get('familyName')}   Lead phone: {f.get('leadPhone')}   Members: {len(members)}")

    print("\nMembers:")
    for i, m in enumerate(members, 1):
        print(f"  {i}. {m.get('name')} | phone: {'Haan' if m.get('hasPhone') else 'Nahi'}"
              f" | checkpoint: {m.get('lastCheckpoint')} | last seen: {m.get('lastSeen')}")

    print("\nBookings:")
    for b in f.get("bookings", []):
        print(f"  {b.get('visitDate')} | {b.get('slotId')} | {b.get('status')} | {b.get('bookingId')}")


if len(sys.argv) < 2:
    sys.exit(USAGE)

arg = sys.argv[1]

if arg.lower() == "all":
    # Sab families ki short list (family code bhool gayi ho to)
    for doc in db.collection("families").stream():
        f = doc.to_dict()
        print(f"{doc.id} | {f.get('familyName')} | {len(f.get('members', []))} members")
else:
    doc = db.collection("families").document(arg.upper()).get()
    if doc.exists:
        show_family(doc.id, doc.to_dict())
    else:
        print("Ye family code nahi mila:", arg.upper())