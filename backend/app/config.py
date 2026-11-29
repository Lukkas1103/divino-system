from functools import lru_cache
from pathlib import Path
from uuid import UUID

from pydantic import AnyHttpUrl, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT / ".env", env_file_encoding="utf-8", extra="ignore"
    )

    database_url: SecretStr | None = None
    supabase_url: AnyHttpUrl | None = None
    supabase_publishable_key: SecretStr | None = None
    shop_auth_user_id: UUID | None = None
    cors_origins: str = ""

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


def _worker_settings() -> Settings | None:
    try:
        from workers import env

        values = {
            "supabase_url": getattr(env, "SUPABASE_URL", None),
            "supabase_publishable_key": getattr(env, "SUPABASE_PUBLISHABLE_KEY", None),
            "shop_auth_user_id": getattr(env, "SHOP_AUTH_USER_ID", None),
            "cors_origins": getattr(env, "CORS_ORIGINS", None),
        }
    except Exception:
        return None

    values = {key: value for key, value in values.items() if value not in (None, "")}
    if not values:
        return None
    return Settings(_env_file=None, **values)


@lru_cache
def get_settings() -> Settings:
    return _worker_settings() or Settings()
