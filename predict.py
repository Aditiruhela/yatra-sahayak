import os
import requests
from dotenv import load_dotenv
from datetime import datetime
from zoneinfo import ZoneInfo
from agent_tools import _festival_dates  # Firestore (config/festivals) se, ab yahan hardcode nahi

# Real Google Popular Times data se nikale gaye multipliers
# (darshan-hours-only average / week average)
DAY_MULTIPLIERS = {
    5: 1.08,  # Saturday
    6: 1.04,  # Sunday
    0: 1.00,  # Monday
    3: 0.99,  # Thursday
    2: 0.98,  # Wednesday
    4: 0.96,  # Friday
    1: 0.95,  # Tuesday
}
load_dotenv()
OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY")
MATHURA_LAT = 27.4924
MATHURA_LON = 77.6737

def test_weather_call():
    url = f"https://api.openweathermap.org/data/2.5/forecast?lat={MATHURA_LAT}&lon={MATHURA_LON}&appid={OPENWEATHER_API_KEY}&units=metric"
    response = requests.get(url)
    print("Status code:", response.status_code)
    print(response.json())

if __name__ == "__main__":
    test_weather_call()

def festival_proximity_multiplier(date_str):
    date = datetime.strptime(date_str, "%Y-%m-%d")

    festival_dates = _festival_dates()
    if date_str in festival_dates:
        return 5.0  # festival day itself — real ~4-6x ka midpoint

    if not festival_dates:
        return 1.0
    min_days_away = min(
        abs((date - datetime.strptime(f, "%Y-%m-%d")).days)
        for f in festival_dates
    )

    # Nearest festival se door, multiplier normal (1.0) ki taraf decay
    decay = {1: 2.5, 2: 1.8, 3: 1.3}
    return decay.get(min_days_away, 1.0)
def get_weather_multiplier(date_str, forecast_data):
    relevant_entries = []

    for entry in forecast_data.get('list', []):
        instant = datetime.fromtimestamp(entry['dt'], ZoneInfo('Asia/Kolkata'))
        entry_date = instant.date().isoformat()
        entry_hour = instant.hour
        # Morning darshan block (6-11) ya evening darshan block (15-21) ke paas ka koi bhi available data point
        if entry_date == date_str and (6 <= entry_hour <= 11 or 15 <= entry_hour <= 21):
            relevant_entries.append(entry)

    if not relevant_entries:
        return 1.0

    avg_pop = sum(e['pop'] for e in relevant_entries) / len(relevant_entries)
    avg_temp = sum(e['main']['temp'] for e in relevant_entries) / len(relevant_entries)

    if avg_pop > 0.7:
        rain_mult = 0.65
    elif avg_pop > 0.3:
        rain_mult = 0.85
    else:
        rain_mult = 1.0

    heat_mult = 0.9 if avg_temp > 36 else 1.0
    return rain_mult * heat_mult

def predict_crowd_level(date_str, weather_mult=1.0, base_normal_estimate=50000):
    date = datetime.strptime(date_str, "%Y-%m-%d")
    day_mult = DAY_MULTIPLIERS[date.weekday()]
    fest_mult = festival_proximity_multiplier(date_str)

    expected_crowd = base_normal_estimate * day_mult * fest_mult * weather_mult
    return expected_crowd

def crowd_to_color(expected_crowd, normal_baseline=50000):
    ratio = expected_crowd / normal_baseline
    if ratio < 1.3:
        return "green"
    elif ratio < 2.5:
        return "yellow"
    else:
        return "red"
    # ---- Testing ----
if __name__ == "__main__":
    url = f"https://api.openweathermap.org/data/2.5/forecast?lat={MATHURA_LAT}&lon={MATHURA_LON}&appid={OPENWEATHER_API_KEY}&units=metric"
    forecast_data = requests.get(url).json()

    test_dates = ["2026-09-06", "2026-09-07", "2026-09-08", "2026-09-09"]

    for d in test_dates:
        w_mult = get_weather_multiplier(d, forecast_data)
        crowd = predict_crowd_level(d, weather_mult=w_mult)
        color = crowd_to_color(crowd)
        print(f"{d}: weather_mult={w_mult:.2f}, expected_crowd={crowd:.0f}, color={color}")