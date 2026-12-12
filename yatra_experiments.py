"""Yatra Sahayak: privacy-utility sweep + fairness Monte Carlo.
Run: pip install numpy && python yatra_experiments.py
"""
import numpy as np

rng = np.random.default_rng(42)  # fixed seed -> same results every run

# ---------- 1. Privacy-utility sweep ----------
TRUE_COUNT = 500   # actual headcount in the slot
TRIALS = 10_000    # repeats per epsilon

print("eps | theory MAE (b) | raw noise MAE | rounded MAE")
for eps in [0.1, 0.5, 1, 2, 5, 10]:
    b = 1.0 / eps                        # scale = sensitivity / eps (sensitivity = 1 person)
    noise = rng.laplace(0, b, TRIALS)    # one Laplace noise sample per trial
    raw = np.abs(noise).mean()           # error if the raw noisy value is published (~ b)
    # error after rounding to whole people (what the endpoint likely returns)
    rounded = np.abs(np.round(TRUE_COUNT + noise) - TRUE_COUNT).mean()
    print(f"{eps:>4} | {b:>14.2f} | {raw:>13.2f} | {rounded:>11.2f}")

# ---------- 2. Fairness Monte Carlo ----------
C = 370                      # slot capacity
ONLINE_CAP = int(C * 0.65)   # 240, same floor rule as the backend


def run(total_demand, online_share, trials=10_000):
    # [walk-in denied, online denied] totals for each policy
    d = {"legacy": [0, 0], "quota": [0, 0]}
    tot_walk = tot_on = 0
    for _ in range(trials):
        online = rng.binomial(total_demand, online_share)  # people trying online
        walk = total_demand - online                       # people at the counter
        tot_on += online
        tot_walk += walk

        # Legacy: online books first and can take every seat
        on_ok = min(online, C)
        walk_ok = min(walk, C - on_ok)
        d["legacy"][0] += walk - walk_ok
        d["legacy"][1] += online - on_ok

        # Quota: online capped at 240, counter keeps its own 130
        # (assumes unused counter seats are NOT released to online)
        on_ok = min(online, ONLINE_CAP)
        walk_ok = min(walk, C - ONLINE_CAP)
        d["quota"][0] += walk - walk_ok
        d["quota"][1] += online - on_ok
    # convert totals to fractions of each group's demand
    return {k: (v[0] / tot_walk, v[1] / tot_on) for k, v in d.items()}


print("\ndemand | online share | walk-in denied (legacy -> quota) | online denied (legacy -> quota)")
for demand in [300, 500, 800]:
    for share in [0.5, 0.65, 0.8]:
        r = run(demand, share)
        print(f"{demand:>6} | {share:>12} | "
              f"{r['legacy'][0]:.1%} -> {r['quota'][0]:.1%} | "
              f"{r['legacy'][1]:.1%} -> {r['quota'][1]:.1%}")