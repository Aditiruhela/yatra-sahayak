from business_time import today_ist
import sys
import numpy as np
from datetime import date
from agent_tools import db  # existing Firebase connection


def add_laplace_noise(true_value, epsilon, sensitivity=15):
    """
    Laplace mechanism.
    sensitivity = ek family maximum kitne members la sakti hai (15)
    epsilon     = privacy budget (chhota = zyada privacy, zyada noise)
    """
    noise = np.random.laplace(0, sensitivity / epsilon)
    noisy_value = true_value + noise
    return max(0, round(noisy_value))


def get_total_bookings_for_date(date_str):
    """Ek date ke saare slots ka total bookedCount jodta hai."""
    total = 0
    found = 0
    for doc in db.collection("slots").stream():
        if doc.id.startswith(date_str + "_"):
            found += 1
            total += doc.to_dict().get("bookedCount", 0)
    print(f"(Debug) {date_str} ke liye {found} slot docs mile")
    return total


if __name__ == "__main__":
    # Default: aaj ki date. Kisi aur date ke liye: python privacy_utils.py 2026-09-25
    date_str = sys.argv[1] if len(sys.argv) > 1 else today_ist()

    real_count = get_total_bookings_for_date(date_str)

    print("Date:", date_str)
    print("Real booking count:", real_count)
    print("Noisy count (epsilon=1, zyada privacy):", add_laplace_noise(real_count, epsilon=1))
    print("Noisy count (epsilon=5, kam privacy):  ", add_laplace_noise(real_count, epsilon=5))