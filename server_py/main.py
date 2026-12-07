from app import make_app
from db import open_db

app = make_app(open_db())
# run:  uvicorn main:app --port 3001 --reload      docs: http://localhost:3001/docs
