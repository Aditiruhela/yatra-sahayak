"""Business dates for the temple, independent of the host timezone."""
from datetime import datetime
from zoneinfo import ZoneInfo

def today_ist():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
