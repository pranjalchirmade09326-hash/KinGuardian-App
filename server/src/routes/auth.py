"""Authentication, JWT/Session, bezs-iam Integration & Protected Home Routes (AUTH-001)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
import uuid
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, Header, status
from pydantic import BaseModel, Field

from src.config import config
from src.db.pool import query
from src.middleware.errors import AppError

auth_router = APIRouter(tags=["Auth & bezs-iam"])

_DEV_JWT_SECRET_DEFAULT = "kinguardian-dev-jwt-secret-change-in-prod"
_PBKDF2_ITERATIONS = 310_000


def _load_jwt_secret() -> bytes:
    """Load and validate JWT signing secret; fail fast in production if weak or default."""
    secret = os.getenv("AUTH_JWT_SECRET", "").strip()
    if config.node_env.lower() == "production":
        if not secret or secret == _DEV_JWT_SECRET_DEFAULT or len(secret) < 32:
            raise RuntimeError(
                "AUTH_JWT_SECRET must be set to a strong secret (>= 32 chars) when NODE_ENV=production."
            )
        return secret.encode("utf-8")
    return (secret or _DEV_JWT_SECRET_DEFAULT).encode("utf-8")


_JWT_SECRET = _load_jwt_secret()
_BEZS_IAM_URL = os.getenv("BEZS_IAM_URL", "").strip().rstrip("/")
_TOKEN_TTL_SECONDS = 60 * 60 * 24  # 24h
_REVOKED_JTIS: set[str] = set()
_USER_SESSION_VERSIONS: dict[str, int] = {}
_AUTH_TABLES_READY = False


async def _ensure_auth_tables() -> None:
    global _AUTH_TABLES_READY
    if _AUTH_TABLES_READY:
        return
    try:
        await query(
            """
            CREATE TABLE IF NOT EXISTS auth_revocations (
                jti TEXT PRIMARY KEY,
                user_id TEXT,
                revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
        await query(
            """
            CREATE TABLE IF NOT EXISTS auth_session_versions (
                user_id TEXT PRIMARY KEY,
                version INTEGER NOT NULL DEFAULT 1,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
        _AUTH_TABLES_READY = True
    except Exception:
        pass


async def _get_user_session_version(user_id: str) -> int:
    await _ensure_auth_tables()
    try:
        res = await query(
            "SELECT version FROM auth_session_versions WHERE user_id = %s LIMIT 1;",
            [str(user_id)],
        )
        if res.rows:
            return int(res.rows[0]["version"])
    except Exception:
        pass
    return _USER_SESSION_VERSIONS.get(str(user_id), 1)

# Fallback dev coordinator profile for AUTH-001 when DB/bezs-iam is in standalone mode
_DEV_TEST_ACCOUNTS: dict[str, dict[str, Any]] = {
    "anjali@kinguardian.com": {
        "id": "11111111-1111-4111-8111-111111111111",
        "name": "Anjali Sharma",
        "email": "anjali@kinguardian.com",
        "password": "password123",
        "role": "coordinator",
        "city": "London",
        "country": "United Kingdom",
        "phone": "447123456789",
        "memberships": [
            {"organization_id": "kinguardian-family-01", "role": "coordinator", "status": "active"}
        ],
    },
    "ramesh@kinguardian.com": {
        "id": "22222222-2222-4222-8222-222222222222",
        "name": "Ramesh Sharma",
        "email": "ramesh@kinguardian.com",
        "password": "password123",
        "role": "parent",
        "city": "Chennai",
        "country": "India",
        "phone": "919270756299",
        "memberships": [
            {"organization_id": "kinguardian-family-01", "role": "parent", "status": "active"}
        ],
    },
}


class SignInRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=1)


class SignUpRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=255)
    role: str = Field(default="coordinator")
    city: Optional[str] = ""
    country: Optional[str] = "India"
    phone: Optional[str] = None


def _hash_password(password: str) -> str:
    """Hash password using PBKDF2-HMAC-SHA256 with a random 16-byte salt."""
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${_b64url_encode(salt)}${_b64url_encode(dk)}"


def _verify_password(password: str, stored_hash: str) -> tuple[bool, bool]:
    """Verify password against stored hash; returns (is_valid, needs_rehash)."""
    if not stored_hash:
        return False, False
    if stored_hash.startswith("pbkdf2_sha256$"):
        parts = stored_hash.split("$")
        if len(parts) != 4:
            return False, False
        try:
            iterations = int(parts[1])
            salt = _b64url_decode(parts[2])
            expected_dk = _b64url_decode(parts[3])
        except Exception:
            return False, False
        actual_dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(actual_dk, expected_dk), iterations < _PBKDF2_ITERATIONS

    # Legacy SHA-256 fallback for existing dev records; rehash on successful login
    legacy_hash = hashlib.sha256(f"kinguardian-salt:{password}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(stored_hash, legacy_hash), True


async def _ensure_credentials_table() -> None:
    try:
        await query(
            """
            CREATE TABLE IF NOT EXISTS auth_credentials (
                email VARCHAR(255) PRIMARY KEY,
                user_id UUID NOT NULL,
                password_hash VARCHAR(128) NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            """
        )
    except Exception:
        pass


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def _issue_jwt(payload: dict[str, Any]) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    now = int(time.time())
    full_payload = {
        **payload,
        "jti": str(uuid.uuid4()),
        "iat": now,
        "exp": now + _TOKEN_TTL_SECONDS,
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(full_payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(_JWT_SECRET, signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def _verify_jwt(token: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Malformed JWT token")
    h_b64, p_b64, s_b64 = parts
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    expected_sig = hmac.new(_JWT_SECRET, signing_input, hashlib.sha256).digest()
    try:
        actual_sig = _b64url_decode(s_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            raise ValueError("Signature mismatch")
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
    except Exception as exc:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "Invalid JWT signature") from exc

    if int(payload.get("exp", 0)) < int(time.time()):
        raise AppError(status.HTTP_401_UNAUTHORIZED, "TOKEN_EXPIRED", "Session token expired")
    jti = payload.get("jti")
    if jti and jti in _REVOKED_JTIS:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "TOKEN_REVOKED", "Session token revoked")
    return payload


async def _log_auth_audit(reason: str, actor_id: Optional[str] = None) -> None:
    try:
        await query(
            """
            INSERT INTO audit_log (actor_id, action, resource_type, resource_id, metadata)
            VALUES (%s, %s, %s, %s, %s);
            """,
            [actor_id, "auth_rejected", "session", actor_id or "anonymous", json.dumps({"reason": reason})],
        )
    except Exception:
        pass


async def _verify_bezs_iam_session(token: str) -> Optional[dict[str, Any]]:
    """Verify Bearer token/session against configured bezs-iam service."""
    if not _BEZS_IAM_URL:
        return None
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                f"{_BEZS_IAM_URL}/api/auth/get-session",
                headers={"Authorization": f"Bearer {token}"},
            )
            if resp.status_code == 200:
                body = resp.json()
                user = body.get("user") or body.get("data", {}).get("user")
                if user:
                    return {
                        "sub": user.get("id"),
                        "email": user.get("email"),
                        "name": user.get("name"),
                        "role": user.get("role", "coordinator"),
                        "memberships": body.get("memberships")
                        or [{"organization_id": body.get("session", {}).get("activeOrganizationId", "default"), "role": user.get("role", "coordinator"), "status": "active"}],
                        "provider": "bezs-iam",
                    }
    except Exception:
        return None
    return None


async def require_authenticated_session(
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    """FastAPI dependency enforcing a valid Bearer JWT or bezs-iam session."""
    if not authorization or not authorization.lower().startswith("bearer "):
        await _log_auth_audit("missing_bearer_token")
        raise AppError(
            status.HTTP_401_UNAUTHORIZED,
            "UNAUTHORIZED",
            "Authentication required: missing Bearer token.",
        )
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        await _log_auth_audit("empty_bearer_token")
        raise AppError(status.HTTP_401_UNAUTHORIZED, "UNAUTHORIZED", "Empty Bearer token.")

    if _BEZS_IAM_URL:
        iam_session = await _verify_bezs_iam_session(token)
        if iam_session:
            return iam_session

    try:
        payload = _verify_jwt(token)
        # Check DB-persisted revocation & session version (AUTH-005 multi-device consistency)
        await _ensure_auth_tables()
        jti = payload.get("jti")
        user_id = str(payload.get("sub") or "")
        if jti:
            try:
                rev = await query("SELECT jti FROM auth_revocations WHERE jti = %s LIMIT 1;", [jti])
                if rev.rows:
                    raise AppError(status.HTTP_401_UNAUTHORIZED, "TOKEN_REVOKED", "Session token revoked")
            except AppError:
                raise
            except Exception:
                pass
        if user_id:
            current_sv = await _get_user_session_version(user_id)
            if int(payload.get("sv", 1)) < current_sv:
                raise AppError(
                    status.HTTP_401_UNAUTHORIZED,
                    "STALE_SESSION_REVOKED",
                    "Stale session invalidated by security policy",
                )
        return payload
    except AppError as exc:
        await _log_auth_audit(exc.code)
        raise


@auth_router.post("/revoke")
async def revoke_token(authorization: Optional[str] = Header(default=None)) -> dict:
    """Revoke the active Bearer token so subsequent calls return 401 (AUTH-003)."""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        try:
            payload = _verify_jwt(token)
            jti = payload.get("jti")
            if jti:
                _REVOKED_JTIS.add(jti)
                await _ensure_auth_tables()
                try:
                    await query(
                        "INSERT INTO auth_revocations (jti, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING;",
                        [jti, str(payload.get("sub") or "")],
                    )
                except Exception:
                    pass
        except AppError:
            pass
    return {"success": True, "data": {"revoked": True}}


@auth_router.post("/revoke-all")
async def revoke_all_sessions(
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Invalidate all active sessions for this user across all devices (AUTH-005)."""
    user_id = str(session.get("sub") or "")
    new_version = _USER_SESSION_VERSIONS.get(user_id, 1) + 1
    _USER_SESSION_VERSIONS[user_id] = new_version
    await _ensure_auth_tables()
    try:
        await query(
            """
            INSERT INTO auth_session_versions (user_id, version)
            VALUES (%s, 2)
            ON CONFLICT (user_id) DO UPDATE SET version = auth_session_versions.version + 1, updated_at = NOW();
            """,
            [user_id],
        )
    except Exception:
        pass
    await _log_auth_audit("sessions_revoked_all", user_id)
    return {"success": True, "data": {"revokedAll": True, "userId": user_id}}


@auth_router.post("/sign-up", status_code=status.HTTP_201_CREATED)
async def sign_up(payload: SignUpRequest) -> dict:
    """Register a user in PostgreSQL users + auth_credentials and return JWT/session."""
    await _ensure_auth_tables()
    await _ensure_credentials_table()
    import re

    email = payload.email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise AppError(status.HTTP_400_BAD_REQUEST, "INVALID_EMAIL", "Please enter a valid email address.")
    phone_val = (payload.phone or "").strip()
    if not re.match(r"^\+?[0-9\s\-()]{7,20}$", phone_val):
        raise AppError(status.HTTP_400_BAD_REQUEST, "PHONE_REQUIRED", "Phone number is required (at least 7 digits).")
    pw = payload.password
    if (
        len(pw) < 8
        or not re.search(r"[A-Z]", pw)
        or not re.search(r"[a-z]", pw)
        or not re.search(r"[0-9]", pw)
        or not re.search(r"[^A-Za-z0-9]", pw)
    ):
        raise AppError(
            status.HTTP_400_BAD_REQUEST,
            "WEAK_PASSWORD",
            "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
        )
    role = payload.role if payload.role in ("coordinator", "parent", "caregiver") else "coordinator"

    existing = await query("SELECT id FROM users WHERE LOWER(email) = %s LIMIT 1;", [email])
    existing_cred = await query(
        "SELECT email FROM auth_credentials WHERE LOWER(email) = %s LIMIT 1;", [email]
    )
    if existing.rows or existing_cred.rows:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "EMAIL_ALREADY_EXISTS",
            "An account with this email already exists.",
        )

    ins = await query(
        """
        INSERT INTO users (name, email, role, city, country, phone)
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING *;
        """,
        [
            payload.name.strip(),
            email,
            role,
            (payload.city or "").strip(),
            (payload.country or "India").strip(),
            payload.phone.strip() if payload.phone else None,
        ],
    )
    db_user = ins.rows[0]

    uid = str(db_user["id"])
    pw_hash = _hash_password(payload.password)
    await query(
        """
        INSERT INTO auth_credentials (email, user_id, password_hash)
        VALUES (%s, %s, %s)
        ON CONFLICT (email) DO NOTHING;
        """,
        [email, uid, pw_hash],
    )

    user_profile = {
        "id": uid,
        "name": db_user.get("name") or payload.name.strip(),
        "email": email,
        "role": db_user.get("role") or role,
        "city": db_user.get("city") or "",
        "country": db_user.get("country") or "India",
        "phone": db_user.get("phone"),
    }
    memberships = [
        {"organization_id": "kinguardian-family-01", "role": user_profile["role"], "status": "active"}
    ]
    current_sv = await _get_user_session_version(uid)
    jwt_token = _issue_jwt(
        {
            "sub": uid,
            "email": email,
            "name": user_profile["name"],
            "role": user_profile["role"],
            "sv": current_sv,
            "memberships": memberships,
        }
    )
    return {
        "success": True,
        "data": {
            "access_token": jwt_token,
            "token_type": "Bearer",
            "provider": "bezs-iam-compatible",
            "user": user_profile,
            "memberships": memberships,
        },
    }


@auth_router.post("/sign-in")
async def sign_in(payload: SignInRequest) -> dict:
    """Authenticate user via bezs-iam (if configured) or local profiles, returning JWT/session."""
    email = payload.email.strip().lower()

    # 1. Delegate to bezs-iam if BEZS_IAM_URL is configured
    if _BEZS_IAM_URL:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.post(
                    f"{_BEZS_IAM_URL}/api/auth/sign-in/email",
                    json={"email": email, "password": payload.password},
                )
            if resp.status_code == 200:
                data = resp.json()
                token = data.get("token") or data.get("access_token") or data.get("session", {}).get("token")
                iam_user = data.get("user") or {}
                if token and iam_user:
                    return {
                        "success": True,
                        "data": {
                            "access_token": token,
                            "token_type": "Bearer",
                            "provider": "bezs-iam",
                            "user": {
                                "id": iam_user.get("id"),
                                "name": iam_user.get("name"),
                                "email": iam_user.get("email"),
                                "role": iam_user.get("role", "coordinator"),
                            },
                            "memberships": data.get("memberships")
                            or [{"organization_id": "bezs-iam", "role": iam_user.get("role", "coordinator"), "status": "active"}],
                        },
                    }
            raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid bezs-iam credentials")
        except AppError:
            raise
        except Exception as exc:
            raise AppError(
                status.HTTP_503_SERVICE_UNAVAILABLE, "IAM_UNAVAILABLE", f"bezs-iam unreachable: {exc}"
            ) from exc

    # 2. Check database `users` table (dev test accounts ONLY allowed when NODE_ENV != production)
    is_production = config.node_env.lower() == "production"
    account = None if is_production else _DEV_TEST_ACCOUNTS.get(email)
    db_user: Optional[dict[str, Any]] = None
    try:
        res = await query("SELECT * FROM users WHERE LOWER(email) = %s LIMIT 1;", [email])
        if res.rows:
            db_user = res.rows[0]
    except Exception:
        db_user = None

    if account and account["password"] == payload.password:
        user_profile = {
            "id": str(db_user["id"]) if db_user else account["id"],
            "name": (db_user.get("name") if db_user else None) or account["name"],
            "email": email,
            "role": (db_user.get("role") if db_user else None) or account["role"],
            "city": (db_user.get("city") if db_user else None) or account["city"],
            "country": (db_user.get("country") if db_user else None) or account["country"],
            "phone": (db_user.get("phone") if db_user else None) or account["phone"],
        }
        memberships = account["memberships"]
    elif db_user:
        await _ensure_credentials_table()
        cred_res = await query(
            "SELECT password_hash FROM auth_credentials WHERE LOWER(email) = %s LIMIT 1;",
            [email],
        )
        if not cred_res.rows:
            raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password")
        is_valid, needs_rehash = _verify_password(
            payload.password, cred_res.rows[0].get("password_hash") or ""
        )
        if not is_valid:
            raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password")
        if needs_rehash:
            try:
                await query(
                    "UPDATE auth_credentials SET password_hash = %s WHERE LOWER(email) = %s;",
                    [_hash_password(payload.password), email],
                )
            except Exception:
                pass
        user_profile = {
            "id": str(db_user["id"]),
            "name": db_user.get("name") or "Coordinator",
            "email": email,
            "role": db_user.get("role") or "coordinator",
            "city": db_user.get("city"),
            "country": db_user.get("country"),
            "phone": db_user.get("phone"),
        }
        memberships = [
            {"organization_id": "kinguardian-family-01", "role": user_profile["role"], "status": "active"}
        ]
    else:
        raise AppError(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "Invalid email or password")

    current_sv = await _get_user_session_version(user_profile["id"])
    jwt_token = _issue_jwt(
        {
            "sub": user_profile["id"],
            "email": user_profile["email"],
            "name": user_profile["name"],
            "role": user_profile["role"],
            "sv": current_sv,
            "memberships": memberships,
        }
    )

    return {
        "success": True,
        "data": {
            "access_token": jwt_token,
            "token_type": "Bearer",
            "provider": "bezs-iam-compatible",
            "user": user_profile,
            "memberships": memberships,
        },
    }


@auth_router.get("/home")
async def protected_coordinator_home(
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Protected Coordinator Home endpoint validating JWT/session, profile, and memberships."""
    user_id = session.get("sub")
    role = session.get("role", "coordinator")
    memberships = session.get("memberships") or []

    profile: dict[str, Any] = {
        "id": user_id,
        "name": session.get("name"),
        "email": session.get("email"),
        "role": role,
    }
    try:
        if user_id:
            res = await query("SELECT * FROM users WHERE id = %s LIMIT 1;", [str(user_id)])
            if res.rows:
                row = res.rows[0]
                profile.update(
                    {
                        "name": row.get("name") or profile["name"],
                        "city": row.get("city"),
                        "country": row.get("country"),
                        "phone": row.get("phone"),
                    }
                )
    except Exception:
        pass

    return {
        "success": True,
        "data": {
            "authenticated": True,
            "provider": session.get("provider", "bezs-iam-compatible"),
            "profile": profile,
            "memberships": memberships,
            "coordinatorAccess": role != "parent",
            "landingRoute": "/(parent)" if role == "parent" else "/(coordinator)",
        },
    }


@auth_router.get("/coordinator-only")
async def require_coordinator_access(
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Reject parent role with 403 Forbidden (AUTH-002)."""
    if session.get("role") == "parent":
        raise AppError(
            status.HTTP_403_FORBIDDEN,
            "COORDINATOR_ROLE_REQUIRED",
            "Forbidden: Parent accounts cannot access coordinator routes.",
        )
    return {"success": True, "data": {"authorized": True, "role": session.get("role")}}


async def assert_family_membership(session: dict[str, Any], target_family_id: str) -> None:
    """Reject cross-family access with 403 Forbidden unless user belongs to target family (AUTH-004)."""
    target = str(target_family_id).strip().lower()
    memberships = session.get("memberships") or []
    allowed_ids = {
        str(m.get("family_id") or m.get("organization_id") or "").strip().lower()
        for m in memberships
        if m.get("status", "active") == "active"
    }
    if target in allowed_ids:
        return

    user_id = session.get("sub")
    if user_id:
        try:
            fam_res = await query(
                "SELECT id FROM families WHERE id = %s AND primary_coordinator_profile_id = %s LIMIT 1;",
                [str(target_family_id), str(user_id)],
            )
            if fam_res.rows:
                return
            mem_res = await query(
                "SELECT id FROM family_memberships WHERE family_id = %s AND user_id = %s AND status = 'active' LIMIT 1;",
                [str(target_family_id), str(user_id)],
            )
            if mem_res.rows:
                return
        except Exception:
            pass

    await _log_auth_audit(f"cross_family_denied:{target}", str(user_id) if user_id else None)
    raise AppError(
        status.HTTP_403_FORBIDDEN,
        "CROSS_FAMILY_ACCESS_DENIED",
        "Forbidden: You do not have membership or care_grant access to this family.",
    )


@auth_router.get("/families/{family_id}/verify")
async def verify_family_access(
    family_id: str,
    session: dict[str, Any] = Depends(require_authenticated_session),
) -> dict:
    """Verify coordinator belongs to family_id (AUTH-004)."""
    await assert_family_membership(session, family_id)
    return {"success": True, "data": {"family_id": family_id, "authorized": True}}


@auth_router.get("/jwks")
async def get_auth_jwks() -> dict[str, Any]:
    """Expose RS256 JWKS for naveenraj-g/fhir-server token verification."""
    from src.services.fhir_gateway import get_jwks

    return get_jwks()
