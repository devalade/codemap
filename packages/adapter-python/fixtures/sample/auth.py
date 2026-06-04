"""Auth helpers."""
from typing import Optional


class SessionService:
    def create(self, user_id: str) -> str:
        return user_id


def reset_password(token: str, password: str) -> bool:
    return bool(token and password)
