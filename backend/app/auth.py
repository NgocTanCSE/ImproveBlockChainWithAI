# Copyright 2026 Blockchain AI Sentinel contributors
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""JWT Authentication module for blockchain risk assessment API."""

import logging
import os
import re
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Optional, Dict, List, Any
import uuid

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import JWTError, jwt
import bcrypt 
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy.orm import Session
from sqlalchemy import func, or_

from app.core.database import get_db
from app.models.models import Organization, User, Wallet, Transaction, Alert, BlockedTransfer, UserProfile




class UpdateProfileDetailsRequest(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None

class UpdateProfilePreferencesRequest(BaseModel):
    email: Optional[bool] = None
    push: Optional[bool] = None
    sms: Optional[bool] = None



def _environment() -> str:
    return (os.getenv("ENVIRONMENT") or "local").strip().lower()


_DEV_ENVIRONMENTS = {"dev", "development", "local", "test", "testing"}

_GENERATED_SECRET_WARNED = False
_GENERATED_JWT_SECRET: Optional[str] = None


def _get_jwt_secret() -> str:
    """Return the JWT secret or fail closed.

    Dev/local/test may run without a configured secret: a random per-process
    secret is generated and a warning is logged (existing tokens stop
    validating on restart). Every other environment raises so the service
    refuses to start with a predictable, shared secret.
    """
    global _GENERATED_SECRET_WARNED, _GENERATED_JWT_SECRET
    secret = (os.getenv("JWT_SECRET_KEY") or "").strip()
    if secret:
        return secret

    if _environment() in _DEV_ENVIRONMENTS:
        if _GENERATED_JWT_SECRET is None:
            _GENERATED_JWT_SECRET = secrets.token_urlsafe(48)
        if not _GENERATED_SECRET_WARNED:
            logger.warning(
                "JWT_SECRET_KEY is not set; generated an ephemeral in-process secret. "
                "Tokens become invalid on restart. Set JWT_SECRET_KEY for stable sessions."
            )
            _GENERATED_SECRET_WARNED = True
        return _GENERATED_JWT_SECRET

    raise RuntimeError(
        "JWT_SECRET_KEY must be set outside dev/local/test environments. "
        'Generate one with: python -c "import secrets;print(secrets.token_urlsafe(48))"'
    )


ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 


def _auth_disabled() -> bool:
    """AUTH_DISABLED is opt-in and only legal in a dev/local/test environment."""
    raw = (os.getenv("AUTH_DISABLED") or "false").strip().lower()
    if raw not in ("1", "true", "yes", "on"):
        return False
    if _environment() not in _DEV_ENVIRONMENTS:
        raise RuntimeError(
            "AUTH_DISABLED=true is only allowed when ENVIRONMENT is dev/local/test; "
            f"refusing to start with ENVIRONMENT={_environment()!r}."
        )
    return True


AUTH_DISABLED = _auth_disabled()


REGISTRATION_RATE_LIMIT = int(os.getenv("REGISTRATION_RATE_LIMIT", "3")) 
REGISTRATION_WINDOW_SECONDS = int(os.getenv("REGISTRATION_WINDOW_SECONDS", "3600")) 
MIN_REGISTRATION_INTERVAL = int(os.getenv("MIN_REGISTRATION_INTERVAL", "30")) 


MAX_LOGIN_ATTEMPTS = int(os.getenv("MAX_LOGIN_ATTEMPTS", "5"))
LOGIN_LOCKOUT_MINUTES = int(os.getenv("LOGIN_LOCKOUT_MINUTES", "15"))
_login_attempts: Dict[str, List[float]] = defaultdict(list)
_login_attempts_lock = Lock()







oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _safe_parse_user_id(user_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(user_id))
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


def _link_registered_user_wallet(db: Session, user: User) -> None:
    """Link newly created regular user to existing wallet-centric data in the system."""
    if not user.wallet_address:
        return

    wallet_address = user.wallet_address.lower()
    wallet = db.query(Wallet).filter(Wallet.address == wallet_address).first()

    tx_total = (
        db.query(func.count(Transaction.id))
        .filter(or_(Transaction.from_address == wallet_address, Transaction.to_address == wallet_address))
        .scalar()
        or 0
    )
    tx_sent_value = (
        db.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.from_address == wallet_address)
        .scalar()
        or 0
    )
    tx_recv_value = (
        db.query(func.coalesce(func.sum(Transaction.value), 0))
        .filter(Transaction.to_address == wallet_address)
        .scalar()
        or 0
    )
    tx_last_activity = (
        db.query(func.max(Transaction.timestamp))
        .filter(or_(Transaction.from_address == wallet_address, Transaction.to_address == wallet_address))
        .scalar()
    )

    alert_count = (
        db.query(func.count(Alert.id))
        .filter(Alert.wallet_address == wallet_address)
        .scalar()
        or 0
    )
    max_warning_count = (
        db.query(func.max(BlockedTransfer.user_warning_count))
        .filter(BlockedTransfer.sender_address == wallet_address)
        .scalar()
        or 0
    )

    if not wallet:
        wallet = Wallet(
            address=wallet_address,
            label=f"{user.username} linked wallet",
            entity_type="Individual",
            account_status="active",
            risk_score=0.0,
            total_transactions=int(tx_total),
            total_value_sent=tx_sent_value,
            total_value_received=tx_recv_value,
            first_seen_at=datetime.now(timezone.utc),
            last_activity_at=tx_last_activity,
            notes="Auto-linked during user registration",
        )
        db.add(wallet)
    else:
        wallet.total_transactions = max(int(wallet.total_transactions or 0), int(tx_total))
        wallet.total_value_sent = tx_sent_value
        wallet.total_value_received = tx_recv_value
        if tx_last_activity:
            wallet.last_activity_at = tx_last_activity
        if not wallet.label:
            wallet.label = f"{user.username} linked wallet"
        if alert_count and not wallet.notes:
            wallet.notes = "Linked to historical alerts before account creation"

    user.warning_count = max(int(user.warning_count or 0), int(max_warning_count))






class RegistrationRateLimiter:
    """IP-based rate limiter for registration to prevent spam accounts."""

    def __init__(self):
        self._registrations: Dict[str, List[float]] = defaultdict(list)
        self._lock = Lock()
        self._last_cleanup = time.time()

    def _cleanup(self) -> None:
        """Remove expired entries."""
        now = time.time()
        if now - self._last_cleanup < 300: 
            return

        cutoff = now - REGISTRATION_WINDOW_SECONDS - 60
        for ip in list(self._registrations.keys()):
            self._registrations[ip] = [t for t in self._registrations[ip] if t > cutoff]
            if not self._registrations[ip]:
                del self._registrations[ip]
        self._last_cleanup = now

    def check_rate_limit(self, ip_address: str) -> tuple[bool, Optional[str], Optional[int]]:
        """
        Check if registration is allowed for this IP.

        Returns:
            Tuple of (allowed, error_message, retry_after_seconds)
        """
        with self._lock:
            self._cleanup()
            now = time.time()

           
            window_start = now - REGISTRATION_WINDOW_SECONDS
            recent = [t for t in self._registrations[ip_address] if t > window_start]

           
            if recent:
                last_registration = max(recent)
                elapsed = now - last_registration
                if elapsed < MIN_REGISTRATION_INTERVAL:
                    wait_time = int(MIN_REGISTRATION_INTERVAL - elapsed) + 1
                    return (False, f"Please wait {wait_time}s before creating another account", wait_time)

           
            if len(recent) >= REGISTRATION_RATE_LIMIT:
                oldest = min(recent)
                wait_time = int(oldest + REGISTRATION_WINDOW_SECONDS - now) + 1
                return (
                    False,
                    f"Too many accounts created. Limit: {REGISTRATION_RATE_LIMIT} per hour. Try again in {wait_time // 60} minutes.",
                    wait_time
                )

            return (True, None, None)

    def record_registration(self, ip_address: str) -> None:
        """Record a successful registration."""
        with self._lock:
            self._registrations[ip_address].append(time.time())



registration_limiter = RegistrationRateLimiter()




DISPOSABLE_EMAIL_DOMAINS = {
    'tempmail.com', 'guerrillamail.com', 'mailinator.com', 'yopmail.com',
    'throwaway.email', '10minutemail.com', 'temp-mail.org', 'fakeinbox.com',
    'trashmail.com', 'getnada.com', 'maildrop.cc', 'mohmal.com',
    'dispostable.com', 'mailnesia.com', 'sharklasers.com', 'guerrillamail.info',
    'tempail.com', 'emailondeck.com', 'mailcatch.com', 'mintemail.com',
}


BOT_USERNAME_PATTERNS = [
    r'^[a-z]{2,4}\d{6,}$',          
    r'^user\d{4,}$',                 
    r'^test\d+$',                    
    r'^[a-z0-9]{20,}$',             
    r'^[a-z]+_\d{8,}$',             
    r'spam|bot|fake|test\d+|temp',  
]


class SpamAccountDetector:
    """Detect suspicious account registration patterns."""

    @staticmethod
    def check_username(username: str) -> tuple[bool, Optional[str]]:
        """
        Check if username looks like a bot-generated name.

        Returns:
            Tuple of (is_suspicious, reason)
        """
        username_lower = username.lower()

       
        for pattern in BOT_USERNAME_PATTERNS:
            if re.match(pattern, username_lower):
                return (True, "Username matches suspicious pattern")

       
        if re.search(r'\d{6,}', username):
            return (True, "Username contains too many consecutive numbers")

       
        keyboard_patterns = ['qwerty', 'asdfgh', 'zxcvbn', 'qazwsx', '123456', 'abcdef']
        for kp in keyboard_patterns:
            if kp in username_lower:
                return (True, "Username contains keyboard pattern")

        return (False, None)

    @staticmethod
    def check_email(email: str) -> tuple[bool, Optional[str]]:
        """
        Check if email uses a disposable domain or suspicious pattern.

        Returns:
            Tuple of (is_suspicious, reason)
        """
        email_lower = email.lower()
        domain = email_lower.split('@')[-1] if '@' in email else ''

       
        if domain in DISPOSABLE_EMAIL_DOMAINS:
            return (True, f"Disposable email domain not allowed: {domain}")

       
        for disposable in DISPOSABLE_EMAIL_DOMAINS:
            if disposable in domain:
                return (True, "Email domain contains known disposable service")

       
        local_part = email_lower.split('@')[0] if '@' in email else ''
        if local_part.count('+') > 1:
            return (True, "Email contains excessive plus-addressing")

       
        if local_part.count('.') > 4:
            return (True, "Email contains excessive dots")

        return (False, None)

    @staticmethod
    def check_wallet_pattern(wallet_address: Optional[str]) -> tuple[bool, Optional[str]]:
        """
        Check if wallet address looks auto-generated or suspicious.

        Returns:
            Tuple of (is_suspicious, reason)
        """
        if not wallet_address:
            return (False, None)

        wallet_lower = wallet_address.lower()

       
        if wallet_lower == '0x' + '0' * 40:
            return (True, "Wallet address is null address")

        if wallet_lower == '0x' + 'f' * 40:
            return (True, "Wallet address is max address")

       
        hex_part = wallet_lower[2:] 
        for chunk_size in [2, 3, 4]:
            chunk = hex_part[:chunk_size]
            if chunk * (40 // chunk_size) == hex_part[:chunk_size * (40 // chunk_size)]:
                return (True, "Wallet address has repeating pattern")

        return (False, None)

    @classmethod
    def analyze_registration(
        cls,
        username: str,
        email: str,
        wallet_address: Optional[str] = None
    ) -> tuple[int, List[str]]:
        """
        Analyze registration data for spam indicators.

        Returns:
            Tuple of (spam_score 0-100, list of reasons)
        """
        spam_score = 0
        reasons = []

       
        is_suspicious, reason = cls.check_username(username)
        if is_suspicious:
            spam_score += 30
            reasons.append(f"Username: {reason}")

       
        is_suspicious, reason = cls.check_email(email)
        if is_suspicious:
            spam_score += 40
            reasons.append(f"Email: {reason}")

       
        is_suspicious, reason = cls.check_wallet_pattern(wallet_address)
        if is_suspicious:
            spam_score += 20
            reasons.append(f"Wallet: {reason}")

        return (min(spam_score, 100), reasons)



SPAM_SCORE_THRESHOLD = 50 






class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(..., min_length=3, max_length=50)
    email: EmailStr = Field(..., max_length=255)
    password: str = Field(..., min_length=8)
    wallet_address: Optional[str] = Field(default=None, max_length=255)
    organization_id: Optional[str] = None
    organization_name: Optional[str] = None

    @field_validator("password")
    @classmethod
    def password_complexity(cls, value: str) -> str:
        if not any(char.isupper() for char in value):
            raise ValueError("Password must contain an uppercase letter")
        if not any(char.islower() for char in value):
            raise ValueError("Password must contain a lowercase letter")
        if not any(char.isdigit() for char in value):
            raise ValueError("Password must contain a digit")
        return value

    @field_validator("wallet_address")
    @classmethod
    def wallet_address_format(cls, value: Optional[str]) -> Optional[str]:
        if value:
            normalized = value.lower().strip()
            if not re.match(r"^0x[a-f0-9]{40}$", normalized):
                raise ValueError("Invalid Ethereum wallet address")
            return normalized
        return None

    @field_validator('username')
    @classmethod
    def username_valid(cls, v):
        if len(v) < 3:
            raise ValueError('Username must be at least 3 characters')
        if len(v) > 50:
            raise ValueError('Username must be less than 50 characters')
        return v.lower().strip()

    @field_validator('password')
    @classmethod
    def password_valid(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters')
        if not re.search(r'[A-Z]', v):
            raise ValueError('Password must contain at least one uppercase letter')
        if not re.search(r'[a-z]', v):
            raise ValueError('Password must contain at least one lowercase letter')
        if not re.search(r'[0-9]', v):
            raise ValueError('Password must contain at least one digit')
        if not re.search(r'[!@#$%^&*(),.?":{}|<>]', v):
            raise ValueError('Password must contain at least one special character')
        return v

    @field_validator('wallet_address')
    @classmethod
    def wallet_address_valid(cls, v):
        if v:
            normalized = v.lower().strip()
            if not re.match(r"^0x[a-f0-9]{40}$", normalized):
                raise ValueError('Invalid Ethereum wallet address')
            return normalized
        return None


class UserLogin(BaseModel):
    """Schema for user login."""
    username: str
    password: str


class Token(BaseModel):
    """JWT token response."""
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class UserResponse(BaseModel):
    """User data response (excludes password)."""
    id: str
    username: str
    email: str
    role: str
    wallet_address: Optional[str]
    warning_count: int
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class TokenData(BaseModel):
    """JWT token payload data."""
    username: str
    user_id: str
    role: str = "user"






def _check_login_lockout(username: str) -> None:
    now = time.time()
    with _login_attempts_lock:
        attempts = _login_attempts.get(username, [])
        attempts = [t for t in attempts if now - t < LOGIN_LOCKOUT_MINUTES * 60]
        _login_attempts[username] = attempts
        if len(attempts) >= MAX_LOGIN_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Account locked due to too many failed login attempts. Try again in {LOGIN_LOCKOUT_MINUTES} minutes."
            )

def _record_login_attempt(username: str, success: bool) -> None:
    with _login_attempts_lock:
        if success:
            _login_attempts.pop(username, None)
        else:
            _login_attempts[username].append(time.time())






def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not hashed_password:
        return False
    try:
        return bool(bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8")))
    except (ValueError, TypeError):
        return False
    except Exception as error:
        logger.error("Password verification failed: %s", error)
        return False


def get_password_hash(password: str) -> str:
    """Hash a password for storage."""
    try:
       
        pw = password.encode("utf-8")[:72]
        return bcrypt.hashpw(pw, bcrypt.gensalt()).decode("utf-8")
    except ValueError as e:
        logger.error(f"Password hashing error: {e}")
        raise HTTPException(
            status_code=500,
            detail="Authentication system internal error. Please contact administrator."
        )


def _generate_unique_wallet_address(db: Session) -> str:
    """Generate a unique Ethereum-like address not used by users/wallets."""
    for _ in range(20):
        candidate = "0x" + secrets.token_hex(20)
        user_exists = db.query(User.id).filter(User.wallet_address == candidate).first() is not None
        wallet_exists = db.query(Wallet.id).filter(Wallet.address == candidate).first() is not None
        if not user_exists and not wallet_exists:
            return candidate
    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Unable to allocate a unique wallet address at the moment"
    )


def _fetch_login_user(db: Session, normalized_username: str) -> Optional[Dict[str, object]]:
    """Fetch user for login (PostgreSQL path only)."""
    user = db.query(User).filter(
        (User.username == normalized_username) |
        (User.email == normalized_username)
    ).first()
    if not user:
        return None

    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "password_hash": user.password_hash,
        "role": user.role,
        "organization_id": user.organization_id,
        "is_active": user.is_active,
    }


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT access token."""
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, _get_jwt_secret(), algorithm=ALGORITHM)
    return encoded_jwt


def get_current_user(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> Optional[User]:
    """
    Get current user from JWT token.

    Returns None if no token or invalid token (allows optional auth).
    Raises HTTPException if token exists but is invalid.
    """
    if not token:
        return None

    try:
        payload = jwt.decode(token, _get_jwt_secret(), algorithms=[ALGORITHM])
        user_id: str = payload.get("sub")
        if user_id is None:
            return None
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id_uuid = _safe_parse_user_id(user_id)
    user = db.query(User).filter(User.id == user_id_uuid).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is disabled"
        )

    return user


def _default_user() -> User:
    """Synthetic admin user for an explicitly opted-in AUTH_DISABLED dev mode.

    Only reachable when ``AUTH_DISABLED=true`` and ``ENVIRONMENT`` is
    dev/local/test (enforced at import time). The role is hardcoded to ``admin``
    so dev consoles keep working; it is never returned in a production run.
    """
    return User(
        id=uuid.uuid4(),
        username="system",
        email="system@localhost",
        password_hash="",
        role="admin",
        organization_id=None,
        is_active=True,
    )


def _system_user(db: Session) -> User:
    """Real admin user from the DB for opted-in no-auth dev mode."""
    try:
        user = db.query(User).filter(User.role == "admin").first()
        if user is not None:
            return user
    except Exception:
        pass
    return _default_user()


def require_auth(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> User:
    """Return the authenticated user; never fall back on a missing/invalid token.

    No token -> 401. Invalid, expired, unknown-user, or disabled-user token ->
    401/403 from :func:`get_current_user`. The only exception is the explicit
    ``AUTH_DISABLED=true`` opt-in in dev/local/test, which returns the seeded
    admin so local consoles keep running.
    """
    if not token:
        if AUTH_DISABLED:
            return _system_user(db)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = get_current_user(token, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def optional_auth(
    token: Optional[str] = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> Optional[User]:
    """Optional authentication - returns User or None without raising errors."""
    if not token:
        return _system_user(db) if AUTH_DISABLED else None
    try:
        return get_current_user(token, db)
    except HTTPException:
        return None


def require_admin(
    current_user: User = Depends(require_auth)
) -> User:
    """Require an admin-capable role. Missing token -> 401, wrong role -> 403."""
    if current_user.role not in ("admin", "system_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user


def admin_or_analyst(
    current_user: User = Depends(require_auth)
) -> User:
    """Require admin, analyst, or governance role - raises 403 otherwise."""
    if current_user.role not in ("admin", "system_admin", "analyst", "security_analyst", "compliance_risk_manager", "ai_data_engineer"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or analyst privileges required"
        )
    return current_user





CSRF_TOKEN_EXPIRE_SECONDS = 3600 


def generate_csrf_token(user_id: str) -> str:
    """Generate a short-lived CSRF token signed with the JWT secret."""
    expire = datetime.now(timezone.utc) + timedelta(seconds=CSRF_TOKEN_EXPIRE_SECONDS)
    return jwt.encode(
        {"sub": user_id, "exp": expire, "type": "csrf"},
        _get_jwt_secret(),
        algorithm=ALGORITHM,
    )


def verify_csrf_token(csrf_token: str) -> Optional[str]:
    """
    Verify a CSRF token and return the user_id if valid.
    Returns None if invalid or expired.
    """
    try:
        payload = jwt.decode(csrf_token, _get_jwt_secret(), algorithms=[ALGORITHM])
        if payload.get("type") != "csrf":
            return None
        return payload.get("sub")
    except JWTError:
        return None


def require_csrf(request: Request) -> None:
    """
    Dependency that checks CSRF token on mutating requests
    when the request carries a cookie but no Authorization header.

    Usage:
        @app.post("/endpoint")
        def my_endpoint(..., _: None = Depends(require_csrf)):
    """
    auth_header = request.headers.get("Authorization", "")
    csrf_cookie = request.cookies.get("auth_token")
    csrf_header = request.headers.get("X-CSRF-Token", "")

   
    if csrf_cookie and not auth_header.startswith("Bearer "):
        if not csrf_header or not verify_csrf_token(csrf_header):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="CSRF token missing or invalid",
            )


@router.get("/profile/full", tags=["Profile"])
def get_profile_full(
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    profile = db.query(UserProfile).filter(UserProfile.user_id == current_user.id).first()
    if not profile:
        profile = UserProfile(user_id=current_user.id)
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return {
        "id": str(current_user.id),
        "username": current_user.username,
        "email": current_user.email,
        "wallet_address": current_user.wallet_address,
        "full_name": profile.full_name or "",
        "phone": profile.phone or "",
        "address": profile.address or "",
        "preferences": profile.preferences or {"email": True, "push": False, "sms": False}
    }


@router.patch("/profile/details", tags=["Profile"])
def update_profile_details(
    payload: UpdateProfileDetailsRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    profile = db.query(UserProfile).filter(UserProfile.user_id == current_user.id).first()
    if not profile:
        profile = UserProfile(user_id=current_user.id)
        db.add(profile)
        db.flush()
    if payload.full_name is not None:
        profile.full_name = payload.full_name
    if payload.phone is not None:
        profile.phone = payload.phone
    if payload.address is not None:
        profile.address = payload.address
    db.commit()
    return {"success": True, "full_name": profile.full_name, "phone": profile.phone, "address": profile.address}


@router.patch("/profile/preferences", tags=["Profile"])
def update_profile_preferences(
    payload: UpdateProfilePreferencesRequest,
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    profile = db.query(UserProfile).filter(UserProfile.user_id == current_user.id).first()
    if not profile:
        profile = UserProfile(user_id=current_user.id)
        db.add(profile)
        db.flush()
    prefs = profile.preferences or {}
    if payload.email is not None:
        prefs["email"] = payload.email
    if payload.push is not None:
        prefs["push"] = payload.push
    if payload.sms is not None:
        prefs["sms"] = payload.sms
    profile.preferences = prefs
    db.commit()
    return {"success": True, "preferences": prefs}






@router.post("/change-password", tags=["Auth"])
def change_password(
    payload: Dict[str, Any],
    current_user: User = Depends(require_auth),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """Change the authenticated user's password.

    Requires the current password when one is set. In demo no-auth deployments
    the system user has no real password hash, so the current-password check is
    only enforced when a hash actually exists (keeps the demo console usable
    while still protecting real accounts).
    """
    current_password = payload.get("current_password", "")
    new_password = payload.get("new_password", "")

    if not new_password:
        raise HTTPException(status_code=400, detail="New password is required")
    if len(new_password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    if current_user.password_hash:
        if not verify_password(current_password, current_user.password_hash):
            raise HTTPException(status_code=400, detail="Current password is incorrect")

    try:
        new_hash = get_password_hash(new_password)
    except Exception as hash_err:
        logger.error(f"Password hashing failed: {hash_err}")
        raise HTTPException(
            status_code=500,
            detail="Unable to change password at this time (password service unavailable)",
        )
    current_user.password_hash = new_hash
    db.add(current_user)
    db.commit()
    return {"success": True, "message": "Password changed successfully"}


@router.get("/users", tags=["User Management"])
def list_users(
    limit: int = 50,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """List active users (admin only, capped at 50 rows)."""
    limit = max(1, min(int(limit or 50), 50))
    users = db.query(User).filter(User.is_active == True).limit(limit).all()
    return {
        "users": [
            {
                "id": str(u.id),
                "username": u.username,
                "email": u.email,
                "role": u.role,
                "wallet_address": u.wallet_address,
                "warning_count": u.warning_count or 0,
                "is_active": u.is_active,
            }
            for u in users
        ]
    }


class BootstrapAdminRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(..., min_length=3, max_length=50)
    email: EmailStr = Field(..., max_length=255)
    password: str = Field(..., min_length=8)


@router.post("/bootstrap-admin", status_code=201, tags=["Authentication"])
def bootstrap_admin(payload: BootstrapAdminRequest, db: Session = Depends(get_db)) -> Dict[str, Any]:
    """Create the first admin account, only when explicitly enabled and no users exist.

    Guard rails: the endpoint does not exist unless ``ENABLE_BOOTSTRAP_ADMIN=1``
    (404 otherwise) and it refuses (409) once the users table is non-empty. This
    replaces hardcoded admin credentials for demos while keeping the bootstrap a
    one-time operation. Callers should set the flag off again after bootstrapping.
    """
    if (os.getenv("ENABLE_BOOTSTRAP_ADMIN") or "").strip() not in ("1", "true", "yes"):
        raise HTTPException(status_code=404, detail="Not found")

    if db.query(func.count(User.id)).scalar() or 0:
        raise HTTPException(status_code=409, detail="Bootstrap already completed")

    username = payload.username.lower().strip()
    email = payload.email.lower().strip()
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=409, detail="Username already registered")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email already registered")

    user = User(
        username=username,
        email=email,
        password_hash=get_password_hash(payload.password),
        role="admin",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return {
        "id": str(user.id),
        "username": user.username,
        "email": user.email,
        "role": user.role,
        "created_at": user.created_at,
    }


def _register_user(payload: UserCreate, request: Request, db: Session) -> Dict[str, Any]:
    ip_address = request.client.host if request.client else "unknown"
    allowed, error_message, retry_after = registration_limiter.check_rate_limit(ip_address)
    if not allowed:
        raise HTTPException(status_code=429, detail=error_message, headers={"Retry-After": str(retry_after)} if retry_after else None)

    username = payload.username.lower().strip()
    email = payload.email.lower().strip()

    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=400, detail="Username already registered")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    spam_score, spam_reasons = SpamAccountDetector.analyze_registration(username, email, payload.wallet_address)
    if spam_score >= SPAM_SCORE_THRESHOLD:
        raise HTTPException(status_code=400, detail="Registration rejected: " + "; ".join(spam_reasons))

    organization_id = None
    if payload.organization_id:
        try:
            organization_id = uuid.UUID(payload.organization_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid organization_id") from exc
        if not db.query(Organization).filter(Organization.id == organization_id).first():
            raise HTTPException(status_code=404, detail="Organization not found")
    elif payload.organization_name:
        organization = db.query(Organization).filter(Organization.name == payload.organization_name).first()
        if organization is None:
            organization = Organization(name=payload.organization_name, slug=payload.organization_name.lower().replace(" ", "-"), contact_email=email, is_active=True)
            db.add(organization)
            db.flush()
        organization_id = organization.id

    user = User(
        username=username,
        email=email,
        password_hash=get_password_hash(payload.password),
        role="user",
        organization_id=organization_id,
        wallet_address=payload.wallet_address,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    if payload.wallet_address:
        _link_registered_user_wallet(db, user)

    registration_limiter.record_registration(ip_address)

    return {
        "id": str(user.id),
        "username": user.username,
        "email": user.email,
        "wallet_address": user.wallet_address,
        "created_at": user.created_at,
    }


@router.post("/register", status_code=201, tags=["Authentication"])
@router.post("/_legacy_/register", status_code=201, tags=["Authentication"], include_in_schema=False)
def register(payload: UserCreate, request: Request, db: Session = Depends(get_db)) -> Dict[str, Any]:
    return _register_user(payload, request, db)


@router.post("/login", tags=["Authentication"])
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)) -> Dict[str, Any]:
    username = form_data.username.lower().strip()
    _check_login_lockout(username)

    user = db.query(User).filter((User.username == username) | (User.email == username)).first()
    if user is None or not verify_password(form_data.password, user.password_hash):
        _record_login_attempt(username, False)
        raise HTTPException(status_code=401, detail="Invalid username or password", headers={"WWW-Authenticate": "Bearer"})

    if not user.is_active:
        raise HTTPException(status_code=403, detail="User account is disabled")

    _record_login_attempt(username, True)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    access_token = create_access_token({"sub": str(user.id), "username": user.username, "role": user.role})
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        "user": {
            "id": str(user.id),
            "username": user.username,
            "email": user.email,
            "role": user.role,
            "wallet_address": user.wallet_address,
        },
    }


@router.get("/me", tags=["Authentication"])
def get_me(current_user: Optional[User] = Depends(get_current_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return {
        "id": str(current_user.id),
        "username": current_user.username,
        "email": current_user.email,
        "role": current_user.role,
        "wallet_address": current_user.wallet_address,
        "warning_count": int(current_user.warning_count or 0),
        "is_active": bool(current_user.is_active),
        "created_at": current_user.created_at,
    }


@router.post("/refresh", tags=["Authentication"])
def refresh_token(current_user: Optional[User] = Depends(get_current_user)) -> Dict[str, Any]:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    access_token = create_access_token({"sub": str(current_user.id), "username": current_user.username, "role": current_user.role})
    return {"access_token": access_token, "token_type": "bearer", "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60}


@router.post("/validate", tags=["Authentication"])
def validate_token(current_user: Optional[User] = Depends(get_current_user)) -> Dict[str, Any]:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return {"valid": True, "user": {"id": str(current_user.id), "username": current_user.username, "role": current_user.role}}


@router.post("/logout", tags=["Authentication"])
def logout(current_user: Optional[User] = Depends(get_current_user)) -> Dict[str, Any]:
    if current_user is None:
        raise HTTPException(status_code=401, detail="Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return {"success": True, "message": "Logged out successfully"}
