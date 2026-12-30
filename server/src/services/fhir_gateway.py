"""Gateway client and RS256 JWKS provider for naveenraj-g/fhir-server."""

from __future__ import annotations

import base64
import logging
import os
import time
from typing import Any, Optional

import httpx
import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

logger = logging.getLogger("kinguardian.fhir_gateway")

_KEY_ID = "kinguardian-fhir-rs256-1"
_PRIVATE_KEY_OBJ: Optional[rsa.RSAPrivateKey] = None
_PRIVATE_KEY_PEM: Optional[str] = None

_DEFAULT_PERMISSIONS = [
    "patient:read",
    "patient:create",
    "patient:update",
    "observation:read",
    "observation:create",
    "medication_request:read",
    "medication_request:create",
    "appointment:read",
    "appointment:create",
    "condition:read",
    "condition:create",
    "diagnostic_report:read",
    "diagnostic_report:create",
    "allergy_intolerance:read",
    "allergy_intolerance:create",
]


def _b64url_uint(val: int) -> str:
    raw = val.to_bytes((val.bit_length() + 7) // 8, byteorder="big")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _get_private_key() -> rsa.RSAPrivateKey:
    global _PRIVATE_KEY_OBJ, _PRIVATE_KEY_PEM
    pem_env = (os.getenv("FHIR_JWT_PRIVATE_KEY") or "").strip()
    if not pem_env:
        raise RuntimeError("FHIR_JWT_PRIVATE_KEY must be set to a valid RSA private key in PEM format.")

    if _PRIVATE_KEY_OBJ is not None and _PRIVATE_KEY_PEM == pem_env:
        return _PRIVATE_KEY_OBJ

    try:
        loaded = serialization.load_pem_private_key(
            pem_env.replace("\\n", "\n").encode("utf-8"),
            password=None,
        )
    except Exception as exc:
        raise RuntimeError("FHIR_JWT_PRIVATE_KEY could not be parsed as an RSA private key.") from exc

    if not isinstance(loaded, rsa.RSAPrivateKey):
        raise RuntimeError("FHIR_JWT_PRIVATE_KEY must be an RSA private key.")

    _PRIVATE_KEY_OBJ = loaded
    _PRIVATE_KEY_PEM = pem_env
    return _PRIVATE_KEY_OBJ


def get_jwks() -> dict[str, Any]:
    """Return JWKS payload for naveenraj-g/fhir-server PyJWKClient verification."""
    pub = _get_private_key().public_key().public_numbers()
    return {
        "keys": [
            {
                "kty": "RSA",
                "use": "sig",
                "alg": "RS256",
                "kid": _KEY_ID,
                "n": _b64url_uint(pub.n),
                "e": _b64url_uint(pub.e),
            }
        ]
    }


def get_fhir_server_url() -> str:
    return (os.getenv("FHIR_SERVER_URL") or "").strip().rstrip("/")


def is_fhir_server_configured() -> bool:
    return bool(get_fhir_server_url())


def mint_fhir_token(
    sub: str = "kinguardian-service",
    org_id: Optional[str] = None,
    permissions: Optional[list[str]] = None,
) -> str:
    """Mint a short-lived RS256 JWT accepted by naveenraj-g/fhir-server."""
    if not permissions:
        raise ValueError("Explicit non-empty FHIR permissions are required.")
    issuer = (os.getenv("FHIR_IAM_ISSUER") or "http://backend:4000").strip().rstrip("/")
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": sub,
        "iss": issuer,
        "aud": issuer,
        "iat": now,
        "exp": now + 300,
        "permissions": list(permissions),
    }
    if org_id:
        payload["activeOrganizationId"] = org_id

    pem = _get_private_key().private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    return jwt.encode(payload, pem, algorithm="RS256", headers={"kid": _KEY_ID})


async def fhir_request(
    method: str,
    path: str,
    *,
    params: Optional[dict[str, Any]] = None,
    json_body: Optional[dict[str, Any]] = None,
    sub: str = "kinguardian-service",
    org_id: Optional[str] = None,
    permissions: Optional[list[str]] = None,
) -> Optional[tuple[int, dict[str, Any]]]:
    """Forward a FHIR R4 request to naveenraj-g/fhir-server; return None if unavailable."""
    base_url = get_fhir_server_url()
    if not base_url:
        return None

    url = f"{base_url}/api/fhir/v1/{path.lstrip('/')}"
    token = mint_fhir_token(sub=sub, org_id=org_id, permissions=permissions)
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/fhir+json",
        "Content-Type": "application/fhir+json",
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.request(
                method,
                url,
                params=params,
                json=json_body,
                headers=headers,
            )
        data = resp.json() if resp.content else {}
        if isinstance(data, dict):
            return resp.status_code, data
        return resp.status_code, {"data": data}
    except Exception as exc:
        logger.warning("Upstream fhir-server unreachable (%s %s): %s", method, url, exc)
        return None


async def get_fhir_metadata() -> Optional[dict[str, Any]]:
    """Fetch CapabilityStatement from upstream fhir-server."""
    base_url = get_fhir_server_url()
    if not base_url:
        return None
    url = f"{base_url}/api/fhir/v1/metadata"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(url, headers={"Accept": "application/fhir+json"})
        if resp.status_code < 400:
            body = resp.json()
            if isinstance(body, dict):
                return body
    except Exception as exc:
        logger.warning("Upstream fhir-server metadata unreachable: %s", exc)
    return None
