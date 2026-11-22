"""Health-check endpoint tests."""

from helpers import make_client


def test_health_returns_ok():
    client = make_client()
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_docs_are_available():
    client = make_client()
    response = client.get("/docs")
    assert response.status_code == 200
