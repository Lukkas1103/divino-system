import ssl
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings
from app.schemas import LoginIn, RefreshIn

bearer = HTTPBearer(auto_error=False)
TLS_CONTEXT = ssl.create_default_context()


def auth_settings(settings: Settings) -> tuple[str, str, UUID]:
    if (
        settings.supabase_url is None
        or settings.supabase_publishable_key is None
        or settings.shop_auth_user_id is None
        or settings.shop_auth_user_id.int == 0
    ):
        raise HTTPException(status_code=503, detail="Autenticação da loja não configurada")
    return (
        str(settings.supabase_url).rstrip("/"),
        settings.supabase_publishable_key.get_secret_value(),
        settings.shop_auth_user_id,
    )


def require_shop(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    settings: Settings = Depends(get_settings),
) -> UUID:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Token de acesso obrigatório")
    url, key, shop_user_id = auth_settings(settings)
    try:
        response = httpx.get(
            f"{url}/auth/v1/user",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {credentials.credentials}",
            },
            timeout=5,
            verify=TLS_CONTEXT,
        )
    except httpx.RequestError:
        raise HTTPException(
            status_code=503, detail="Serviço de autenticação indisponível"
        ) from None
    if response.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Sessão inválida ou expirada")
    if response.status_code != 200:
        raise HTTPException(status_code=503, detail="Falha ao validar sessão")
    try:
        user_id = UUID(response.json()["id"])
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=503, detail="Resposta inválida da autenticação") from None
    if user_id != shop_user_id:
        raise HTTPException(status_code=403, detail="Conta sem acesso à loja")
    return user_id


def _token_request(grant_type: str, body: dict, settings: Settings) -> dict:
    url, key, shop_user_id = auth_settings(settings)
    try:
        response = httpx.post(
            f"{url}/auth/v1/token",
            params={"grant_type": grant_type},
            headers={"apikey": key, "Content-Type": "application/json"},
            json=body,
            timeout=5,
            verify=TLS_CONTEXT,
        )
    except httpx.RequestError:
        raise HTTPException(
            status_code=503, detail="Serviço de autenticação indisponível"
        ) from None
    if response.status_code in (400, 401, 403, 422):
        raise HTTPException(status_code=401, detail="Credenciais ou sessão inválidas")
    if response.status_code != 200:
        raise HTTPException(status_code=503, detail="Falha na autenticação")
    try:
        data = response.json()
        user_id = UUID(data["user"]["id"])
        tokens = {
            key: data[key] for key in ("access_token", "refresh_token", "expires_in", "token_type")
        }
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=503, detail="Resposta inválida da autenticação") from None
    if user_id != shop_user_id:
        raise HTTPException(status_code=403, detail="Conta sem acesso à loja")
    return tokens


def login(payload: LoginIn, response: Response, settings: Settings = Depends(get_settings)):
    response.headers["Cache-Control"] = "no-store"
    return _token_request("password", payload.model_dump(), settings)


def refresh(payload: RefreshIn, response: Response, settings: Settings = Depends(get_settings)):
    response.headers["Cache-Control"] = "no-store"
    return _token_request("refresh_token", payload.model_dump(), settings)
