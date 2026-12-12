from business_time import today_ist
"""
Yatra Sahayak — backend API (FastAPI)

Ye ek hi server do kaam karta hai:
1. AI assistant ko web se accessible banata hai (POST /api/chat)
2. Insights dashboard ke liye data deta hai (fairness, privacy, crowd, bookings)

CHALANE KA TAREEKA
  pip install -r requirements.txt
  uvicorn main:app --reload --port 8000

Frontend isi server ko http://localhost:8000/api/... pe call karega.
serviceAccountKey.json aur GROQ_API_KEY sirf isi server pe rehte hain —
kabhi bhi browser/frontend ko nahi bhejna.
"""
import os
from dotenv import load_dotenv
import requests
from datetime import date
from typing import List, Optional

load_dotenv()

from fastapi import FastAPI, HTTPException, Header, Depends
import secrets
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from yatra_assistant import ask_assistant
from fairness_audit import get_fairness_report
from privacy_utils import get_total_bookings_for_date, add_laplace_noise
from predict import predict_crowd_level, crowd_to_color, get_weather_multiplier
from show_bookings import get_bookings_summary

app = FastAPI(title="Yatra Sahayak API")

def require_admin(x_admin_token: str = Header(default="")):
    expected = os.getenv("ADMIN_API_TOKEN", "")
    if not expected or not secrets.compare_digest(x_admin_token, expected):
        raise HTTPException(403, "Admin access required")


# Demo ke liye "*" — production mein apni asli website ka domain daalo
# (e.g. ["https://yatrasahayak.web.app"]) taaki koi aur site tumhari API na hit kar sake.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "http://localhost:5500,http://127.0.0.1:5500").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- Chat ----------

class ChatRequest(BaseModel):
    message: str
    history: List[List[str]] = []  # [["user", "..."], ["assistant", "..."], ...]


class ChatResponse(BaseModel):
    reply: str
    history: List[List[str]]


@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest):
    if len(req.message) > 2000 or len(req.history) > 10 or any(len(h) != 2 or h[0] not in ("user", "assistant") or len(h[1]) > 4000 for h in req.history):
        raise HTTPException(422, "Invalid or excessive chat history")
    history = [tuple(h) for h in req.history]
    try:
        reply = ask_assistant(req.message, history)
    except Exception as e:
        raise HTTPException(500, "Assistant unavailable")
    return ChatResponse(reply=reply, history=[list(h) for h in history[-10:]])


# ---------- Insights ----------

@app.get("/api/insights/fairness", dependencies=[Depends(require_admin)])
def fairness():
    try:
        return get_fairness_report()
    except Exception as e:
        raise HTTPException(500, "Service unavailable")


@app.get("/api/insights/privacy", dependencies=[Depends(require_admin)])
def privacy(date_str: Optional[str] = None):
    d = date_str or today_ist()
    try:
        real = get_total_bookings_for_date(d)
    except Exception as e:
        raise HTTPException(500, "Service unavailable")
    return {
        "date": d,
        "notice": "Noise demonstration only; not a differential privacy guarantee",
        "noisy_high_privacy": add_laplace_noise(real, epsilon=1),
        "noisy_low_privacy": add_laplace_noise(real, epsilon=5),
    }


@app.get("/api/insights/crowd", dependencies=[Depends(require_admin)])
def crowd(date_str: Optional[str] = None):
    d = date_str or today_ist()

    try:
        url = (
            f"https://api.openweathermap.org/data/2.5/forecast"
            f"?lat=27.4924&lon=77.6737"
            f"&appid={os.getenv('OPENWEATHER_API_KEY')}"
            f"&units=metric"
        )

        response = requests.get(url, timeout=10)
        forecast_data = response.json()

        weather_mult = get_weather_multiplier(d, forecast_data)

        expected = predict_crowd_level(
            d,
            weather_mult=weather_mult
        )

    except Exception as e:
        raise HTTPException(500, "Service unavailable")

    return {
        "date": d,
        "expected_crowd": round(expected),
        "level": crowd_to_color(expected)
    }


@app.get("/api/insights/bookings", dependencies=[Depends(require_admin)])
def bookings(date_str: Optional[str] = None):
    d = date_str or today_ist()
    try:
        return get_bookings_summary(d)
    except Exception as e:
        raise HTTPException(500, "Service unavailable")


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/auth/firebase-config")
def firebase_config():
    def _clean(val):
        s = (val or "").strip()
        if not s or s.startswith("your_") or s.startswith("paste_"):
            return None
        return s

    api_key = _clean(os.getenv("FIREBASE_API_KEY"))
    project_id = _clean(os.getenv("FIREBASE_PROJECT_ID"))
    auth_domain = _clean(os.getenv("FIREBASE_AUTH_DOMAIN")) or (f"{project_id}.firebaseapp.com" if project_id else None)
    storage_bucket = _clean(os.getenv("FIREBASE_STORAGE_BUCKET")) or (f"{project_id}.firebasestorage.app" if project_id else None)
    messaging_sender_id = _clean(os.getenv("FIREBASE_MESSAGING_SENDER_ID"))
    app_id = _clean(os.getenv("FIREBASE_APP_ID"))

    return {
        "configured": bool(api_key and project_id),
        "apiKey": api_key,
        "projectId": project_id,
        "authDomain": auth_domain,
        "storageBucket": storage_bucket,
        "messagingSenderId": messaging_sender_id,
        "appId": app_id,
    }


@app.get("/api/weather")
def weather():
    key = os.getenv("OPENWEATHER_API_KEY")
    if not key:
        return {"list": []}
    try:
        response = requests.get("https://api.openweathermap.org/data/2.5/forecast", params={"lat":27.4924,"lon":77.6737,"appid":key,"units":"metric"}, timeout=10)
        response.raise_for_status()
        return response.json()
    except (requests.RequestException, ValueError):
        return {"list": []}
