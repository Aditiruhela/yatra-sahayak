import os
from datetime import datetime
from zoneinfo import ZoneInfo
from dotenv import load_dotenv
from langchain_groq import ChatGroq
from langchain.agents import create_agent
from agent_tools import (get_slot_status, is_festival_day, get_family_booking,
                         get_temple_timings, get_festival_dates)
from safety_filter import is_allowed

load_dotenv()

llm = ChatGroq(
    model="openai/gpt-oss-20b",
    api_key=os.getenv("GROQ_API_KEY")
)

SYSTEM_PROMPT = f"""You are Yatra Sahayak, the assistant for visitors of Shri Krishna Janmabhoomi temple, Mathura.
Today is {datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()}.

STYLE
- Reply in the user's language and script (Hinglish -> Roman script). Never use Devanagari unless the user does.
- Keep it to 1-3 lines. Answer only what was asked; add nothing extra (e.g. no aarti unless asked). Use a table only when several items are requested.

FACTS (Yatra Sahayak darshan slots, 1 hour each)
- Normal day, Apr-Sep: 5-11 AM and 4-8 PM. Oct-Mar: 5-11 AM and 3-8 PM.
- Festival day: 7 AM to 2 AM (next day).
- Aarti times are not verified; do not provide them.
- Closing time = end of that day's last slot.
For a general timing question, answer from these facts using today's date. Do not ask for a date.

TOOLS (dates as YYYY-MM-DD; use the current year if no year is provided; resolve aaj/kal/today from today's date)
- get_slot_status: bookings, capacity and time of each slot on a date
- get_temple_timings, is_festival_day: timings and day type for a specific date
- get_festival_dates: list of festival days
- Personal booking lookup is unavailable in public chat; use My Bookings locally.

RULES
- Use only the facts above and tool results. If something is not covered (temple rules, fees, etc.), say: Mere paas ye jankari nahi hai.
- Never guess or invent timings.
"""

BLOCK_MESSAGE = ("Main sirf Yatra Sahayak se related sawaalon mein help kar sakta hoon "
                 "(booking, slots, festival, crowd, family booking).")

agent = create_agent(
    llm,
    tools=[get_slot_status, is_festival_day, get_temple_timings, get_festival_dates],
    system_prompt=SYSTEM_PROMPT
)


def ask_assistant(user_message, history):
    # Step 1: safety filter, pichli baat ke saath
    if not is_allowed(user_message, history):
        return BLOCK_MESSAGE
    # Step 2: agent chalao, error aaye to chat band na ho
    try:
        current_agent = create_agent(llm, tools=[get_slot_status, is_festival_day, get_temple_timings, get_festival_dates], system_prompt=SYSTEM_PROMPT.replace(SYSTEM_PROMPT.split('Today is ')[1].split('.')[0], datetime.now(ZoneInfo('Asia/Kolkata')).date().isoformat()))
        response = current_agent.invoke({"messages": history[-10:] + [("user", user_message)]})
        reply = response["messages"][-1].content
    except Exception as e:
        print("(Agent error)", e)
        return "Kuch technical dikkat aayi, kripya dobara try karein."
    # Step 3: sirf successful baatein history mein jaati hain
    history.append(("user", user_message))
    history.append(("assistant", reply))
    return reply


if __name__ == "__main__":
    print("Yatra Sahayak chalu hai. Band karne ke liye 'exit' likho.")
    history = []
    while True:
        msg = input("\nAap: ").strip()
        if msg.lower() in ("exit", "quit"):
            break
        if not msg:
            continue
        print("Sahayak:", ask_assistant(msg, history))