from fastapi import FastAPI

# This creates the application object. Everything else attaches to it.
app = FastAPI(title="Lost & Found API")


# @app.get("/health") means: when a browser sends GET /health, run this function.
@app.get("/health")
def health_check():
    # FastAPI turns this Python dictionary into JSON automatically.
    return {"status": "ok"}