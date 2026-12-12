import os
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, firestore

load_dotenv()
# Initialize Firebase Admin SDK from env path (fallback: local serviceAccountKey.json)
_sa_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH") or os.getenv("GOOGLE_APPLICATION_CREDENTIALS") or "serviceAccountKey.json"
cred = credentials.Certificate(_sa_path)
firebase_admin.initialize_app(cred)
db = firestore.client()
#test:how much family is registered
families=db.collection('families').stream()
count = sum(1 for _ in families)
print(f"Connected! Total families in database: {count}")
