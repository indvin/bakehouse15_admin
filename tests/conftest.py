import os

os.environ["BH15_DATABASE_URL"] = "sqlite://"
os.environ["BH15_ADMIN_PASSWORD"] = "test-pass"
os.environ["BH15_SECRET_KEY"] = "test-secret-key-0123456789"
os.environ["BH15_COOKIE_SECURE"] = "false"
os.environ["BH15_SEED_DEMO"] = "0"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import security  # noqa: E402
from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    security.reset_throttle()
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def auth(client):
    assert client.post("/api/auth/login", json={"password": "test-pass"}).status_code == 200
    return client
