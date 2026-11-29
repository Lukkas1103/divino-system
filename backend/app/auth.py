import json
import ssl
from uuid import UUID

import httpx
from fastapi import Depends, HTTPException, Request, Response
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


async def _auth_response(
    request: Request,
    method: str,
    url: str,
    headers: dict[str, str],
    params: dict[str, str] | None = None,
    body: dict | None = None,
) -> tuple[int, dict | None]:
    if "env" in request.scope:
        from workers import fetch

        full_url = url
        if params:
            qs = "&".join(f"{k}={v}" for k, v in params.items())
            full_url = f"{url}?{qs}"
        options = {"method": method, "headers": headers}
        if body is not None:
            options["body"] = json.dumps(body)
        try:
            response = await fetch(full_url, **options)
        except Exception:
            raise HTTPException(
                status_code=503, detail="Serviço de autenticação indisponível"
            ) from None
        status = response.status
        try:
            data = json.loads(await response.text()) if status == 200 else None
        except (ValueError, TypeError):
            data = None
        return status, data

    try:
        if method == "GET":
            response = httpx.get(url, headers=headers, timeout=5, verify=TLS_CONTEXT)
        else:
            response = httpx.post(
                url,
                params=params,
                headers=headers,
                json=body,
                timeout=5,
                verify=TLS_CONTEXT,
            )
    except httpx.RequestError:
        raise HTTPException(
            status_code=503, detail="Serviço de autenticação indisponível"
        ) from None
    try:
        data = response.json() if response.status_code == 200 else None
    except ValueError:
        data = None
    return response.status_code, data


async def require_shop(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    settings: Settings = Depends(get_settings),
) -> UUID:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Token de acesso obrigatório")
    url, key, shop_user_id = auth_settings(settings)
    status, data = await _auth_response(
        request,
        "GET",
        f"{url}/auth/v1/user",
        {"apikey": key, "Authorization": f"Bearer {credentials.credentials}"},
    )
    if status in (401, 403):
        raise HTTPException(status_code=401, detail="Sessão inválida ou expirada")
    if status != 200:
        raise HTTPException(status_code=503, detail="Falha ao validar sessão")
    try:
        user_id = UUID(data["id"])
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=503, detail="Resposta inválida da autenticação") from None
    if user_id != shop_user_id:
        raise HTTPException(status_code=403, detail="Conta sem acesso à loja")
    return user_id


async def _token_request(
    request: Request, grant_type: str, body: dict, settings: Settings
) -> dict:
    url, key, shop_user_id = auth_settings(settings)
    status, data = await _auth_response(
        request,
        "POST",
        f"{url}/auth/v1/token",
        {"apikey": key, "Content-Type": "application/json"},
        params={"grant_type": grant_type},
        body=body,
    )
    if status in (400, 401, 403, 422):
        raise HTTPException(status_code=401, detail="Credenciais ou sessão inválidas")
    if status != 200:
        raise HTTPException(status_code=503, detail="Falha na autenticação")
    try:
        user_id = UUID(data["user"]["id"])
        tokens = {
            key: data[key] for key in ("access_token", "refresh_token", "expires_in", "token_type")
        }
    except (ValueError, KeyError, TypeError):
        raise HTTPException(status_code=503, detail="Resposta inválida da autenticação") from None
    if user_id != shop_user_id:
        raise HTTPException(status_code=403, detail="Conta sem acesso à loja")
    return tokens


async def login(
    request: Request,
    payload: LoginIn,
    response: Response,
    settings: Settings = Depends(get_settings),
):
    response.headers["Cache-Control"] = "no-store"
    return await _token_request(request, "password", payload.model_dump(), settings)


async def refresh(
    request: Request,
    payload: RefreshIn,
    response: Response,
    settings: Settings = Depends(get_settings),
):
    response.headers["Cache-Control"] = "no-store"
    return await _token_request(request, "refresh_token", payload.model_dump(), settings)
