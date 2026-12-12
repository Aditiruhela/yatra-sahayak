import os
import requests
import firebase_admin
from datetime import datetime
from firebase_admin import credentials, firestore
from dotenv import load_dotenv

load_dotenv()
OPENWEATHER_API_KEY = os.getenv("OPENWEATHER_API_KEY")
API_KEY = os.getenv("FESTIVAL_API_KEY")

LAT = 27.4924
LON = 77.6737

_sa_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or "serviceAccountKey.json"
cred = credentials.Certificate(_sa_path)
firebase_admin.initialize_app(cred)

db = firestore.client()


def update_festivals():
    year = datetime.now().year

    url = "https://shubh.live/api/v1/panchang/festivals"

    response = requests.get(
        url,
        headers={"X-API-Key": API_KEY},
        params={
            "lat": LAT,
            "lon": LON,
            "year": year
        },
        timeout=20
    )

    response.raise_for_status()
    data = response.json()

    festivals = data.get("festivals", [])

    dates = []

    for festival in festivals:
        if festival.get("date"):
            dates.append(festival["date"])

    dates = sorted(set(dates))

    db.collection("config").document("festivals").set({
        "year": year,
        "dates": dates,
        "updatedAt": firestore.SERVER_TIMESTAMP,
        "source": "ShubhAI Panchang API"
    })

    print(f"Updated {len(dates)} festival dates for {year}")


if __name__ == "__main__":
    update_festivals()