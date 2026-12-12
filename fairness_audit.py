from agent_tools import db  # shared Firebase connection — apna alag initialize mat karo


def get_fairness_report():
    """
    Har slot ka online vs total capacity check karta hai — batata hai
    kitna capacity counter (offline) walo ke liye reserved hai, aur
    kahin online bookings us reserved limit ko cross to nahi kar gayi
    (violation).
    """
    slots = db.collection('slots').stream()
    total_capacity = total_online = total_booked = 0
    violations = []

    for doc in slots:
        data = doc.to_dict()
        capacity = data.get('capacity', 0)
        online_cap = data.get('onlineCapacity', capacity)
        booked = data.get('bookedCount', 0)

        total_capacity += capacity
        total_online += online_cap
        total_booked += booked

        if booked > online_cap:
            violations.append({"slot_id": doc.id, "booked": booked, "online_capacity": online_cap})

    reserved = total_capacity - total_online
    reserved_pct = (reserved / total_capacity * 100) if total_capacity else 0

    return {
        "total_capacity": total_capacity,
        "total_online_capacity": total_online,
        "total_booked": total_booked,
        "reserved_for_counter": reserved,
        "reserved_pct": round(reserved_pct, 1),
        "violations": violations,
    }


def run_fairness_audit():
    report = get_fairness_report()
    print(f"Total capacity: {report['total_capacity']}, Online: {report['total_online_capacity']}, "
          f"Reserved for counter: {report['reserved_for_counter']} ({report['reserved_pct']}%)")
    print(f"Violations: {len(report['violations'])}" if report['violations'] else "No fairness violations found.")


if __name__ == "__main__":
    run_fairness_audit()
