"""Settings, read from BH15_* environment variables (or a local .env file)."""
import logging
import secrets
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

log = logging.getLogger("bh15")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="BH15_", env_file=".env", extra="ignore")

    env: str = "development"  # "production" turns on the strict start-up checks
    database_url: str = "sqlite:///./bakehouse15.db"
    admin_password: str = ""
    secret_key: str = ""
    timezone: str = "Asia/Kolkata"
    cookie_secure: bool | None = None  # None = secure only in production
    seed_demo: bool = False
    shop_name: str = "Bake House 15"
    session_days: int = 14

    @property
    def is_prod(self) -> bool:
        return self.env.lower() == "production"

    @property
    def secure_cookie(self) -> bool:
        return self.is_prod if self.cookie_secure is None else self.cookie_secure


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_prod:
        problems = []
        if len(s.admin_password) < 8:
            problems.append("BH15_ADMIN_PASSWORD (at least 8 characters)")
        if len(s.secret_key) < 16:
            problems.append("BH15_SECRET_KEY (at least 16 characters)")
        if problems:
            raise RuntimeError("Refusing to start in production without: " + ", ".join(problems))
    else:
        if not s.admin_password:
            s.admin_password = "bakehouse15"
            log.warning("BH15_ADMIN_PASSWORD not set; using the development password 'bakehouse15'.")
        if not s.secret_key:
            s.secret_key = secrets.token_urlsafe(32)  # sessions reset on every restart
    return s
