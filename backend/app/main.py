from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db

app = FastAPI(title="Lost & Found API")


@app.get("/health")
def health_check():
    return {"status": "ok"}


# Depends(get_db) tells FastAPI: "create a session, pass it in as `db`,
# and close it when the request is finished."
@app.get("/health/db")
def database_health_check(db: Session = Depends(get_db)):
    # SELECT 1 is the smallest possible query. If it works, the
    # connection, password and database name are all correct.
    db.execute(text("SELECT 1"))
    return {"database": "connected"}