from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Pydantic reads this value from the .env file (or from a real
    # environment variable). If it is missing, the app refuses to start,
    # which is better than failing later with a confusing error.
    database_url: str

    # Tell Pydantic where the .env file is (relative to where you run uvicorn).
    model_config = SettingsConfigDict(env_file=".env")


# Create ONE settings object. Other files do: from app.config import settings
settings = Settings()