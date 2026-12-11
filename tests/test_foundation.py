"""Foundation tests that do not require a Gemini API call or key."""

from __future__ import annotations

import asyncio
import importlib

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app.ai.models import AIRecommendationState, AIRecommendationsResult
from backend.app.config import ConfigurationError, Settings
from backend.app.schemas.requests import ArticleGenerationRequest, URLAnalysisRequest
from backend.app.schemas.responses import ErrorResponse
from backend.app.seo.models import SEOScore
from backend.app.seo.engine import analyze_html
from backend.app.seo.models import FetchMetadata


def test_valid_configuration_loading() -> None:
    settings = Settings.from_environment(
        {
            "APP_ENV": "test",
            "GEMINI_API_KEY": "test-only-key",
            "ALLOWED_CORS_ORIGINS": "http://localhost:8501, chrome-extension://test",
            "MAX_URL_LENGTH": "2048",
        }
    )

    assert settings.environment == "test"
    assert settings.gemini_api_key == "test-only-key"
    assert settings.allowed_cors_origins == ["http://localhost:8501", "chrome-extension://test"]


def test_production_configuration_allows_optional_gemini() -> None:
    settings = Settings.from_environment(
        {"APP_ENV": "production", "GEMINI_API_KEY": "", "API_ACCESS_TOKEN": "production-test-token"}
    )
    assert settings.gemini_api_key is None


def test_production_configuration_requires_api_token() -> None:
    with pytest.raises(ConfigurationError, match="API_ACCESS_TOKEN"):
        Settings.from_environment({"APP_ENV": "production", "GEMINI_API_KEY": ""})


def test_url_schema_accepts_http_and_https() -> None:
    assert str(URLAnalysisRequest(url="https://example.com").url) == "https://example.com/"
    assert str(URLAnalysisRequest(url="http://example.com/path").url) == "http://example.com/path"


def test_url_schema_rejects_unsupported_scheme_and_length() -> None:
    with pytest.raises(ValidationError):
        URLAnalysisRequest(url="ftp://example.com")
    with pytest.raises(ValidationError):
        URLAnalysisRequest(url="https://example.com/" + ("a" * 2_100))


def test_article_request_constraints() -> None:
    valid = ArticleGenerationRequest(topic="SEO testing", keywords=["seo", "testing"], tone="professional")
    assert valid.tone == "professional"

    with pytest.raises(ValidationError):
        ArticleGenerationRequest(topic="", keywords=[], tone="professional")
    with pytest.raises(ValidationError):
        ArticleGenerationRequest(topic="valid topic", keywords=[str(i) for i in range(21)], tone="professional")
    with pytest.raises(ValidationError):
        ArticleGenerationRequest(topic="valid topic", keywords=["x" * 81], tone="professional")


@pytest.mark.parametrize("score", [0, 100])
def test_score_boundaries_are_valid(score: int) -> None:
    result = SEOScore(overall_score=score, points_earned=score, categories=[])
    assert result.overall_score == score


@pytest.mark.parametrize("score", [-1, 101])
def test_score_outside_range_is_rejected(score: int) -> None:
    with pytest.raises(ValidationError):
        SEOScore(overall_score=score, points_earned=score, categories=[])


def test_error_response_structure_and_request_id() -> None:
    from backend.app.api.errors import error_payload

    class State:
        request_id = "req-test-123"

    class Request:
        state = State()

    payload = error_payload(Request(), "invalid_request", "Safe message")
    parsed = ErrorResponse.model_validate(payload)
    assert parsed.error.code == "invalid_request"
    assert parsed.error.request_id == "req-test-123"


@pytest.fixture()
def api_client(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("API_ACCESS_TOKEN", "test-token")
    monkeypatch.setenv("ALLOWED_CORS_ORIGINS", "http://localhost:8501")

    import backend.app.config as config

    config.get_settings.cache_clear()
    import backend.app.main as main

    main = importlib.reload(main)
    with TestClient(main.app) as client:
        yield client


def test_request_id_is_present_on_success_and_validation_error(api_client: TestClient) -> None:
    response = api_client.get("/health")
    assert response.status_code == 200
    assert response.headers["x-request-id"]

    invalid = api_client.post("/generate-article", json={}, headers={"Authorization": "Bearer test-token"})
    assert invalid.status_code == 422
    assert invalid.headers["x-request-id"]
    assert invalid.json()["error"]["code"] == "invalid_request"


def test_cors_uses_configured_origin_without_wildcard(api_client: TestClient) -> None:
    allowed = api_client.options(
        "/health",
        headers={
            "Origin": "http://localhost:8501",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:8501"
    assert allowed.headers["access-control-allow-origin"] != "*"


def test_cors_allows_the_analysis_budget_header_for_configured_clients(api_client: TestClient) -> None:
    allowed = api_client.options(
        "/analyse-url",
        headers={
            "Origin": "http://localhost:8501",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization, Content-Type, X-SEO-Analysis-Budget-Ms",
        },
    )
    assert allowed.status_code == 200
    assert "x-seo-analysis-budget-ms" in allowed.headers["access-control-allow-headers"].lower()


def test_unconfigured_ai_returns_safe_public_error(api_client: TestClient) -> None:
    response = api_client.post(
        "/generate-article",
        json={"topic": "SEO foundations", "keywords": ["seo"], "tone": "professional"},
        headers={"Authorization": "Bearer test-token"},
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "upstream_ai_unavailable"
    assert "Traceback" not in response.text
    assert "GEMINI_API_KEY" not in response.text

    boost = api_client.post(
        "/boost-seo",
        json={"url": "https://example.com/"},
        headers={"Authorization": "Bearer test-token"},
    )
    assert boost.status_code == 503
    assert boost.json()["error"]["code"] == "upstream_ai_unavailable"
    assert "example.com" not in boost.text


@pytest.fixture()
def deterministic_analysis(monkeypatch: pytest.MonkeyPatch):
    html = (
        "<html lang='en'><head><title>Stable title for analysis</title></head><body><h1>Stable page</h1></body></html>"
    )

    async def fake_analysis(url: str, fetcher=None):
        metadata = FetchMetadata(
            requested_url=url,
            final_url=url,
            status_code=200,
            content_type="text/html",
            content_length=len(html),
            bytes_read=len(html),
            redirect_count=0,
            elapsed_time=0.1,
        )
        return {"status": "success", **analyze_html(html, url, metadata).model_dump(mode="json")}

    import backend.seo_crawler as crawler

    monkeypatch.setattr(crawler, "get_full_seo_analysis_for_url", fake_analysis)
    return fake_analysis


def test_analysis_api_returns_deterministic_contract_without_gemini(
    api_client: TestClient, deterministic_analysis
) -> None:
    headers = {"Authorization": "Bearer test-token"}
    first = api_client.post("/analyse-url", json={"url": "https://example.com/"}, headers=headers)
    second = api_client.post("/analyse-url", json={"url": "https://example.com/"}, headers=headers)
    assert first.status_code == second.status_code == 200
    assert first.json()["deterministic_score"] == second.json()["deterministic_score"]
    assert "html" not in first.json()
    assert "meta_keywords" not in first.json()

    with_ai = api_client.post(
        "/analyse-url",
        json={"url": "https://example.com/", "include_ai_recommendations": True},
        headers=headers,
    )
    assert with_ai.status_code == 200
    assert with_ai.json()["ai_recommendations"]["state"] == "configuration_error"
    assert with_ai.json()["deterministic_score"] == first.json()["deterministic_score"]


@pytest.mark.parametrize(
    ("budget_ms", "analysis_delay", "ai_delay", "state", "provider_called"),
    [
        ("200", 0, 0.6, "timed_out", True),
        ("1", 0.03, 0, "timed_out", False),
        ("500", 0, 0, "available", True),
        (None, 0, 0.03, "available", True),
    ],
)
def test_analysis_budget_limits_only_optional_ai(
    api_client: TestClient,
    deterministic_analysis,
    monkeypatch: pytest.MonkeyPatch,
    budget_ms: str | None,
    analysis_delay: float,
    ai_delay: float,
    state: str,
    provider_called: bool,
) -> None:
    import backend.seo_crawler as crawler

    calls = 0
    cancelled = False

    async def analyze(url: str, fetcher=None):
        await asyncio.sleep(analysis_delay)
        return await deterministic_analysis(url, fetcher)

    class Provider:
        async def aclose(self):
            pass

        async def recommendations(self, analysis, request_id=None):
            nonlocal calls, cancelled
            calls += 1
            try:
                await asyncio.sleep(ai_delay)
            except asyncio.CancelledError:
                cancelled = True
                raise
            return AIRecommendationsResult(state=AIRecommendationState.AVAILABLE)

    monkeypatch.setattr(crawler, "get_full_seo_analysis_for_url", analyze)
    monkeypatch.setattr(api_client.app.state, "gemini_service", Provider())
    headers = {"Authorization": "Bearer test-token"}
    if budget_ms is not None:
        headers["X-SEO-Analysis-Budget-Ms"] = budget_ms
    payload = {"url": "https://example.com/"}
    deterministic = api_client.post("/analyse-url", headers=headers, json=payload)
    response = api_client.post("/analyse-url", headers=headers, json={**payload, "include_ai_recommendations": True})
    assert response.status_code == deterministic.status_code == 200
    assert response.json()["ai_recommendations"]["state"] == state
    assert response.json()["deterministic_score"] == deterministic.json()["deterministic_score"]
    assert response.json()["checks"] == deterministic.json()["checks"]
    assert calls == int(provider_called)
    assert cancelled == (state == "timed_out" and provider_called)


@pytest.mark.parametrize("value", ["0", "120001", "NaN"])
def test_invalid_analysis_budget_is_rejected(api_client: TestClient, value: str) -> None:
    response = api_client.post(
        "/analyse-url",
        headers={"Authorization": "Bearer test-token", "X-SEO-Analysis-Budget-Ms": value},
        json={"url": "https://example.com/", "include_ai_recommendations": True},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_request"
