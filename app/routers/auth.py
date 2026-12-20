from fastapi import APIRouter, HTTPException, Request

from ..config import get_settings
from ..schemas import LoginIn
from ..security import check_password, client_ip, throttle_check, throttle_clear, throttle_fail

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login")
def login(body: LoginIn, request: Request):
    ip = client_ip(request)
    throttle_check(ip)
    if not check_password(body.password):
        throttle_fail(ip)
        raise HTTPException(401, "Wrong password.")
    throttle_clear(ip)
    request.session.clear()
    request.session["admin"] = True
    return {"ok": True}


@router.post("/logout")
def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    return {"authenticated": bool(request.session.get("admin")), "shop": get_settings().shop_name}
