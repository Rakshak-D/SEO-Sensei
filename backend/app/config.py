"""Typed, centralized application configuration.

This module deliberately contains configuration loading only. It does not
implement URL/network safety policy; that is a later hardening phase.
"""

from __future__ import annotations

import ipaddress
import os
import re
from functools import lru_cache
from typing import Any

from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator, model_validator


_TURNSTILE_TEST_SITEKEYS = frozenset(
    {
        "1x00000000000000000000AA",
        "2x00000000000000000000AB",
        "1x00000000000000000000BB",
        "2x00000000000000000000BB",
        "3x00000000000000000000FF",
    }
)
_TURNSTILE_TEST_SECRETS = frozenset(
    {
        "1x0000000000000000000000000000000AA",
        "2x0000000000000000000000000000000AA",
        "3x0000000000000000000000000000000AA",
    }
)


class ConfigurationError(RuntimeError):
    """Raised when required production configuration is missing or invalid."""


class Settings(BaseModel):
    """Application settings loaded from environment variables."""

    model_config = ConfigDict(extra="ignore", frozen=True, hide_input_in_errors=True)

    environment: str = Field(default="development", min_length=1, max_length=32)
    gemini_api_key: str | None = Field(default=None, min_length=1)
    gemini_model: str = Field(default="gemini-3.8-flash", min_length=1, max_length=100)
    allowed_cors_origins: list[str] = Field(default_factory=list)
    api_access_token: str | None = Field(default=None, min_length=1)
    api_base_url: str | None = Field(default=None, max_length=500)
    dashboard_api_access_token: str | None = Field(default=None, min_length=1)
    browser_auth_enabled: bool = False
    browser_auth_accounts_file: str | None = Field(default=None, max_length=1_024)
    browser_app_origin: str | None = Field(default=None, max_length=512)
    browser_session_idle_timeout_seconds: int = Field(default=1_800, ge=60, le=3_600)
    browser_session_absolute_lifetime_seconds: int = Field(default=28_800, ge=300, le=86_400)
    browser_session_capacity: int = Field(default=64, ge=1, le=64)
    guest_audits_enabled: bool = False
    guest_app_origin: str | None = Field(default=None, max_length=512)
    guest_session_lifetime_seconds: int = Field(default=3_600, ge=300, le=86_400)
    guest_session_capacity: int = Field(default=2_048, ge=1, le=10_000)
    guest_bootstrap_per_minute: int = Field(default=20, ge=1, le=100)
    guest_bootstrap_per_hour: int = Field(default=120, ge=1, le=1_000)
    guest_bot_attempts_per_minute: int = Field(default=5, ge=1, le=30)
    guest_bot_attempts_per_hour: int = Field(default=30, ge=1, le=300)
    guest_audits_per_visitor_per_minute: int = Field(default=2, ge=1, le=10)
    guest_audits_per_visitor_per_hour: int = Field(default=8, ge=1, le=50)
    guest_audits_per_ip_per_minute: int = Field(default=5, ge=1, le=20)
    guest_audits_per_ip_per_hour: int = Field(default=20, ge=1, le=100)
    guest_audits_global_per_minute: int = Field(default=8, ge=1, le=50)
    guest_audits_global_per_hour: int = Field(default=60, ge=1, le=500)
    guest_global_audits_per_day: int = Field(default=250, ge=1, le=50_000)
    guest_audit_max_concurrent: int = Field(default=2, ge=1, le=10)
    guest_audit_concurrent_per_visitor: int = Field(default=1, ge=1, le=2)
    guest_request_body_timeout_seconds: float = Field(default=5.0, gt=0, le=15)
    guest_analysis_timeout_seconds: float = Field(default=15.0, gt=0, le=30)
    guest_session_max_keys: int = Field(default=2_048, ge=1, le=10_000)
    guest_ip_max_keys: int = Field(default=1_024, ge=1, le=20_000)
    guest_response_size_bytes: int = Field(default=262_144, ge=1_024, le=1_000_000)
    guest_crawl_enabled: bool = False
    guest_crawl_max_pages: int = Field(default=40, ge=1, le=200)
    guest_crawl_concurrency: int = Field(default=4, ge=1, le=8)
    guest_crawl_timeout_seconds: float = Field(default=90.0, gt=0, le=300)
    guest_crawls_per_visitor_per_hour: int = Field(default=4, ge=1, le=100)
    guest_crawls_global_per_day: int = Field(default=100, ge=1, le=10_000)
    guest_page_checks_per_visitor_per_hour: int = Field(default=30, ge=1, le=300)
    guest_page_checks_global_per_day: int = Field(default=600, ge=1, le=20_000)
    guest_ai_enabled: bool = False
    guest_ai_per_visitor_per_hour: int = Field(default=20, ge=1, le=500)
    guest_ai_global_per_day: int = Field(default=300, ge=1, le=50_000)
    guest_turnstile_sitekey: str | None = Field(default=None, max_length=255)
    guest_turnstile_secret_key: SecretStr | None = None
    guest_turnstile_expected_hostname: str | None = Field(default=None, max_length=253)
    guest_turnstile_action: str | None = Field(default=None, max_length=32)
    guest_turnstile_test_mode: bool = False
    guest_process_local_limits_confirmed: bool = False
    guest_runtime_worker_count: int = Field(default=1, ge=1, le=32)
    cors_allow_credentials: bool = False
    trusted_proxy_networks: list[str] = Field(default_factory=list)
    app_version: str = Field(default="1.0.0", min_length=1, max_length=64)
    log_level: str = Field(default="INFO", min_length=1, max_length=16)
    metrics_enabled: bool = True
    graceful_shutdown_timeout_seconds: int = Field(default=10, ge=1, le=120)

    request_timeout_seconds: float = Field(default=10.0, gt=0, le=120)
    max_request_body_size_bytes: int = Field(default=1_000_000, gt=0, le=10_000_000)
    max_crawl_response_size_bytes: int = Field(default=2_000_000, gt=0, le=20_000_000)
    max_redirects: int = Field(default=3, ge=0, le=10)
    max_fetch_connections: int = Field(default=10, ge=1, le=100)
    max_fetch_keepalive_connections: int = Field(default=5, ge=0, le=100)
    max_url_length: int = Field(default=2_048, ge=256, le=8_192)
    max_topic_length: int = Field(default=500, ge=32, le=5_000)
    max_keyword_count: int = Field(default=20, ge=1, le=100)
    max_keyword_length: int = Field(default=80, ge=8, le=500)
    max_ai_input_size: int = Field(default=30_000, ge=1_000, le=200_000)
    max_ai_output_size: int = Field(default=50_000, ge=1_000, le=50_000)
    ai_request_timeout_seconds: float = Field(default=20.0, gt=0, le=120)
    ai_retry_count: int = Field(default=1, ge=0, le=3)
    ai_retry_backoff_seconds: float = Field(default=0.5, ge=0, le=10)
    ai_max_concurrency: int = Field(default=3, ge=1, le=20)
    max_ai_recommendation_count: int = Field(default=5, ge=1, le=10)
    max_ai_recommendation_length: int = Field(default=1_000, ge=100, le=2_000)
    analysis_rate_limit_per_minute: int = Field(default=30, ge=1, le=10_000)
    analysis_rate_limit_per_hour: int = Field(default=300, ge=1, le=100_000)
    ai_rate_limit_per_minute: int = Field(default=10, ge=1, le=10_000)
    ai_rate_limit_per_hour: int = Field(default=60, ge=1, le=100_000)
    article_rate_limit_per_minute: int = Field(default=3, ge=1, le=10_000)
    article_rate_limit_per_hour: int = Field(default=20, ge=1, le=100_000)
    boost_rate_limit_per_minute: int = Field(default=5, ge=1, le=10_000)
    boost_rate_limit_per_hour: int = Field(default=30, ge=1, le=100_000)
    rate_limit_max_keys: int = Field(default=10_000, ge=100, le=100_000)

    @field_validator("allowed_cors_origins", mode="before")
    @classmethod
    def parse_origins(cls, value: Any) -> list[str]:
        if value is None or value == "":
            return []
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return list(value)

    @field_validator("trusted_proxy_networks", mode="before")
    @classmethod
    def parse_proxy_networks(cls, value: Any) -> list[str]:
        if value is None or value == "":
            return []
        if isinstance(value, str):
            return [network.strip() for network in value.split(",") if network.strip()]
        return list(value)

    @field_validator("trusted_proxy_networks")
    @classmethod
    def validate_proxy_networks(cls, value: list[str]) -> list[str]:
        for network in value:
            try:
                ipaddress.ip_network(network, strict=False)
            except ValueError as exc:
                raise ValueError("Invalid trusted proxy network.") from exc
        return value

    @field_validator("environment")
    @classmethod
    def normalize_environment(cls, value: str) -> str:
        return value.strip().lower()

    @model_validator(mode="after")
    def validate_browser_auth(self) -> "Settings":
        if not self.browser_auth_enabled:
            return self

        if not self.browser_auth_accounts_file:
            raise ValueError("Browser authentication requires an account source.")
        if not os.path.isabs(self.browser_auth_accounts_file):
            raise ValueError("Browser authentication account source must be an absolute path.")
        if not self.browser_app_origin:
            raise ValueError("Browser authentication requires an allowed application origin.")

        origin = self.browser_app_origin
        from urllib.parse import urlsplit

        try:
            parsed = urlsplit(origin)
            hostname = parsed.hostname
            port = parsed.port
        except ValueError as exc:
            raise ValueError("Browser application origin is invalid.") from exc

        if (
            not hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path
            or parsed.query
            or parsed.fragment
            or parsed.scheme != "https"
            or "*" in origin
            or hostname.endswith(".")
        ):
            raise ValueError("Browser application origin must be one exact origin without a path.")

        try:
            hostname.encode("ascii")
        except UnicodeEncodeError as exc:
            raise ValueError("Browser application origin must use an ASCII hostname or punycode.") from exc

        host = hostname.lower()
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None

        if address is None and not re.fullmatch(
            r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*",
            host,
        ):
            raise ValueError("Browser application origin hostname is invalid.")

        default_port = 443
        if port == 0:
            raise ValueError("Browser application origin port is invalid.")
        if port == default_port:
            raise ValueError("Browser application origin must omit its default port.")

        authority_host = f"[{host}]" if address is not None and address.version == 6 else host
        authority = f"{authority_host}:{port}" if port is not None else authority_host
        canonical_origin = f"{parsed.scheme}://{authority}"
        if origin != canonical_origin:
            raise ValueError("Browser application origin must be in canonical form.")

        if self.browser_session_absolute_lifetime_seconds < self.browser_session_idle_timeout_seconds:
            raise ValueError("Browser session absolute lifetime must be at least its idle timeout.")
        return self

    @model_validator(mode="after")
    def validate_guest_audits(self) -> "Settings":
        if not self.guest_audits_enabled:
            return self

        if not self.guest_app_origin:
            raise ValueError("Guest audits require an application origin.")

        from urllib.parse import urlsplit

        origin = self.guest_app_origin
        try:
            parsed = urlsplit(origin)
            hostname = parsed.hostname
            port = parsed.port
        except ValueError as exc:
            raise ValueError("Guest application origin is invalid.") from exc

        if (
            not hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.path
            or parsed.query
            or parsed.fragment
            or parsed.scheme != "https"
            or "*" in origin
            or hostname.endswith(".")
        ):
            raise ValueError("Guest application origin must be one exact HTTPS origin without a path.")
        try:
            hostname.encode("ascii")
        except UnicodeEncodeError as exc:
            raise ValueError("Guest application origin must use an ASCII hostname or punycode.") from exc

        host = hostname.lower()
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None
        if address is None and not re.fullmatch(
            r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*",
            host,
        ):
            raise ValueError("Guest application origin hostname is invalid.")

        if port == 0 or port == 443:
            raise ValueError("Guest application origin must omit the default port and use a valid port.")
        authority_host = f"[{host}]" if address is not None and address.version == 6 else host
        authority = f"{authority_host}:{port}" if port is not None else authority_host
        if origin != f"https://{authority}":
            raise ValueError("Guest application origin must be in canonical form.")

        if self.guest_bootstrap_per_minute > self.guest_bootstrap_per_hour:
            raise ValueError("Guest bootstrap minute limit cannot exceed its hourly limit.")
        if self.guest_bot_attempts_per_minute > self.guest_bot_attempts_per_hour:
            raise ValueError("Guest bot-attempt minute limit cannot exceed its hourly limit.")
        if self.guest_audits_per_visitor_per_minute > self.guest_audits_per_visitor_per_hour:
            raise ValueError("Guest visitor minute limit cannot exceed its hourly limit.")
        if self.guest_audits_per_ip_per_minute > self.guest_audits_per_ip_per_hour:
            raise ValueError("Guest IP minute limit cannot exceed its hourly limit.")
        if self.guest_audits_global_per_minute > self.guest_audits_global_per_hour:
            raise ValueError("Guest global minute limit cannot exceed its hourly limit.")
        if self.guest_audits_global_per_hour > self.guest_global_audits_per_day:
            raise ValueError("Guest global hourly limit cannot exceed its daily limit.")

        if self.guest_turnstile_test_mode:
            if self.environment not in {"test", "development"}:
                raise ValueError("Guest Turnstile test mode is limited to local development and tests.")
            if self.environment == "development":
                loopback = host == "localhost" or (address is not None and address.is_loopback)
                if not loopback:
                    raise ValueError("Guest Turnstile test mode requires a loopback development origin.")
        elif not all(
            (
                self.guest_turnstile_sitekey,
                self.guest_turnstile_secret_key,
                self.guest_turnstile_expected_hostname,
                self.guest_turnstile_action,
            )
        ):
            raise ValueError("Guest audits require complete Turnstile verification settings.")

        sitekey = self.guest_turnstile_sitekey or ""
        if sitekey and not sitekey.strip():
            raise ValueError("Guest Turnstile sitekey is invalid.")
        secret_value = ""
        if self.guest_turnstile_secret_key is not None:
            secret_value = self.guest_turnstile_secret_key.get_secret_value()
            if not secret_value.strip() or len(secret_value) > 512:
                raise ValueError("Guest Turnstile secret key is invalid.")

        if self.guest_turnstile_expected_hostname and (
            self.guest_turnstile_expected_hostname.lower() != host
            or self.guest_turnstile_expected_hostname != self.guest_turnstile_expected_hostname.lower()
        ):
            raise ValueError("Guest Turnstile hostname must exactly match the application origin.")
        if self.guest_turnstile_action and not re.fullmatch(r"[A-Za-z0-9_-]{1,32}", self.guest_turnstile_action):
            raise ValueError("Guest Turnstile action is invalid.")

        if self.environment in {"production", "prod"}:
            if sitekey.strip() in _TURNSTILE_TEST_SITEKEYS or secret_value.strip() in _TURNSTILE_TEST_SECRETS:
                raise ValueError("Production guest audits require non-test Turnstile credentials.")
            if not self.guest_process_local_limits_confirmed:
                raise ValueError("Production guest audits require verified single-process topology confirmation.")
            if self.guest_runtime_worker_count != 1:
                raise ValueError("Production guest audits require exactly one API worker.")
        return self

    @classmethod
    def from_environment(cls, environ: dict[str, str] | None = None) -> "Settings":
        """Load settings without ever printing secret values."""

        load_dotenv()
        source = os.environ if environ is None else environ

        browser_auth_enabled = source.get("BROWSER_AUTH_ENABLED", "false")
        values: dict[str, Any] = {
            "environment": source.get("APP_ENV", "development"),
            "gemini_api_key": source.get("GEMINI_API_KEY") or None,
            "gemini_model": source.get("GEMINI_MODEL", "gemini-3.8-flash"),
            "allowed_cors_origins": source.get("ALLOWED_CORS_ORIGINS", ""),
            "api_access_token": source.get("API_ACCESS_TOKEN") or None,
            "api_base_url": source.get("API_BASE_URL") or None,
            "dashboard_api_access_token": source.get("DASHBOARD_API_ACCESS_TOKEN") or None,
            "browser_auth_enabled": browser_auth_enabled,
            "cors_allow_credentials": source.get("CORS_ALLOW_CREDENTIALS", "false"),
            "trusted_proxy_networks": source.get("TRUSTED_PROXY_NETWORKS", ""),
            "app_version": source.get("APP_VERSION", "1.0.0"),
            "log_level": source.get("LOG_LEVEL", "INFO"),
            "metrics_enabled": source.get("METRICS_ENABLED", "true"),
            "graceful_shutdown_timeout_seconds": source.get("GRACEFUL_SHUTDOWN_TIMEOUT_SECONDS", 10),
            "request_timeout_seconds": source.get("REQUEST_TIMEOUT_SECONDS", 10.0),
            "max_request_body_size_bytes": source.get("MAX_REQUEST_BODY_SIZE_BYTES", 1_000_000),
            "max_crawl_response_size_bytes": source.get("MAX_CRAWL_RESPONSE_SIZE_BYTES", 2_000_000),
            "max_redirects": source.get("MAX_REDIRECTS", 3),
            "max_fetch_connections": source.get("MAX_FETCH_CONNECTIONS", 10),
            "max_fetch_keepalive_connections": source.get("MAX_FETCH_KEEPALIVE_CONNECTIONS", 5),
            "max_url_length": source.get("MAX_URL_LENGTH", 2_048),
            "max_topic_length": source.get("MAX_TOPIC_LENGTH", 500),
            "max_keyword_count": source.get("MAX_KEYWORD_COUNT", 20),
            "max_keyword_length": source.get("MAX_KEYWORD_LENGTH", 80),
            "max_ai_input_size": source.get("MAX_AI_INPUT_SIZE", 30_000),
            "max_ai_output_size": source.get("MAX_AI_OUTPUT_SIZE", 50_000),
            "ai_request_timeout_seconds": source.get("AI_REQUEST_TIMEOUT_SECONDS", 20.0),
            "ai_retry_count": source.get("AI_RETRY_COUNT", 1),
            "ai_retry_backoff_seconds": source.get("AI_RETRY_BACKOFF_SECONDS", 0.5),
            "ai_max_concurrency": source.get("AI_MAX_CONCURRENCY", 3),
            "max_ai_recommendation_count": source.get("MAX_AI_RECOMMENDATION_COUNT", 5),
            "max_ai_recommendation_length": source.get("MAX_AI_RECOMMENDATION_LENGTH", 1_000),
            "analysis_rate_limit_per_minute": source.get("ANALYSIS_RATE_LIMIT_PER_MINUTE", 30),
            "analysis_rate_limit_per_hour": source.get("ANALYSIS_RATE_LIMIT_PER_HOUR", 300),
            "ai_rate_limit_per_minute": source.get("AI_RATE_LIMIT_PER_MINUTE", 10),
            "ai_rate_limit_per_hour": source.get("AI_RATE_LIMIT_PER_HOUR", 60),
            "article_rate_limit_per_minute": source.get("ARTICLE_RATE_LIMIT_PER_MINUTE", 3),
            "article_rate_limit_per_hour": source.get("ARTICLE_RATE_LIMIT_PER_HOUR", 20),
            "boost_rate_limit_per_minute": source.get("BOOST_RATE_LIMIT_PER_MINUTE", 5),
            "boost_rate_limit_per_hour": source.get("BOOST_RATE_LIMIT_PER_HOUR", 30),
            "rate_limit_max_keys": source.get("RATE_LIMIT_MAX_KEYS", 10_000),
            "guest_audits_enabled": source.get("GUEST_AUDITS_ENABLED", "false"),
            "guest_app_origin": source.get("GUEST_APP_ORIGIN") or None,
            "guest_session_lifetime_seconds": source.get("GUEST_SESSION_LIFETIME_SECONDS", 3_600),
            "guest_session_capacity": source.get("GUEST_SESSION_CAPACITY", 2_048),
            "guest_bootstrap_per_minute": source.get("GUEST_BOOTSTRAP_PER_MINUTE", 20),
            "guest_bootstrap_per_hour": source.get("GUEST_BOOTSTRAP_PER_HOUR", 120),
            "guest_bot_attempts_per_minute": source.get("GUEST_BOT_ATTEMPTS_PER_MINUTE", 5),
            "guest_bot_attempts_per_hour": source.get("GUEST_BOT_ATTEMPTS_PER_HOUR", 30),
            "guest_audits_per_visitor_per_minute": source.get("GUEST_AUDITS_PER_VISITOR_PER_MINUTE", 2),
            "guest_audits_per_visitor_per_hour": source.get("GUEST_AUDITS_PER_VISITOR_PER_HOUR", 8),
            "guest_audits_per_ip_per_minute": source.get("GUEST_AUDITS_PER_IP_PER_MINUTE", 5),
            "guest_audits_per_ip_per_hour": source.get("GUEST_AUDITS_PER_IP_PER_HOUR", 20),
            "guest_audits_global_per_minute": source.get("GUEST_AUDITS_GLOBAL_PER_MINUTE", 8),
            "guest_audits_global_per_hour": source.get("GUEST_AUDITS_GLOBAL_PER_HOUR", 60),
            "guest_global_audits_per_day": source.get("GUEST_GLOBAL_AUDITS_PER_DAY", 250),
            "guest_audit_max_concurrent": source.get("GUEST_AUDIT_MAX_CONCURRENT", 2),
            "guest_audit_concurrent_per_visitor": source.get("GUEST_AUDIT_CONCURRENT_PER_VISITOR", 1),
            "guest_request_body_timeout_seconds": source.get("GUEST_REQUEST_BODY_TIMEOUT_SECONDS", 5.0),
            "guest_analysis_timeout_seconds": source.get("GUEST_ANALYSIS_TIMEOUT_SECONDS", 15.0),
            "guest_session_max_keys": source.get("GUEST_SESSION_MAX_KEYS", 2_048),
            "guest_ip_max_keys": source.get("GUEST_IP_MAX_KEYS", 1_024),
            "guest_response_size_bytes": source.get("GUEST_RESPONSE_SIZE_BYTES", 262_144),
            "guest_crawl_enabled": source.get("GUEST_CRAWL_ENABLED", "false"),
            "guest_crawl_max_pages": source.get("GUEST_CRAWL_MAX_PAGES", 40),
            "guest_crawl_concurrency": source.get("GUEST_CRAWL_CONCURRENCY", 4),
            "guest_crawl_timeout_seconds": source.get("GUEST_CRAWL_TIMEOUT_SECONDS", 90.0),
            "guest_crawls_per_visitor_per_hour": source.get("GUEST_CRAWLS_PER_VISITOR_PER_HOUR", 4),
            "guest_crawls_global_per_day": source.get("GUEST_CRAWLS_GLOBAL_PER_DAY", 100),
            "guest_page_checks_per_visitor_per_hour": source.get("GUEST_PAGE_CHECKS_PER_VISITOR_PER_HOUR", 30),
            "guest_page_checks_global_per_day": source.get("GUEST_PAGE_CHECKS_GLOBAL_PER_DAY", 600),
            "guest_ai_enabled": source.get("GUEST_AI_ENABLED", "false"),
            "guest_ai_per_visitor_per_hour": source.get("GUEST_AI_PER_VISITOR_PER_HOUR", 20),
            "guest_ai_global_per_day": source.get("GUEST_AI_GLOBAL_PER_DAY", 300),
            "guest_turnstile_sitekey": source.get("GUEST_TURNSTILE_SITEKEY") or None,
            "guest_turnstile_secret_key": source.get("GUEST_TURNSTILE_SECRET_KEY") or None,
            "guest_turnstile_expected_hostname": source.get("GUEST_TURNSTILE_EXPECTED_HOSTNAME") or None,
            "guest_turnstile_action": source.get("GUEST_TURNSTILE_ACTION") or None,
            "guest_turnstile_test_mode": source.get("GUEST_TURNSTILE_TEST_MODE", "false"),
            "guest_process_local_limits_confirmed": source.get("GUEST_PROCESS_LOCAL_LIMITS_CONFIRMED", "false"),
            "guest_runtime_worker_count": source.get("WEB_CONCURRENCY", source.get("UVICORN_WORKERS", 1)),
        }

        auth_is_enabled = (
            browser_auth_enabled
            if isinstance(browser_auth_enabled, bool)
            else str(browser_auth_enabled).strip().lower() in {"1", "true", "yes", "on"}
        )
        if auth_is_enabled:
            values.update(
                {
                    "browser_auth_accounts_file": source.get("BROWSER_AUTH_ACCOUNTS_FILE") or None,
                    "browser_app_origin": source.get("BROWSER_APP_ORIGIN") or None,
                    "browser_session_idle_timeout_seconds": source.get("BROWSER_SESSION_IDLE_TIMEOUT_SECONDS", 1_800),
                    "browser_session_absolute_lifetime_seconds": source.get(
                        "BROWSER_SESSION_ABSOLUTE_LIFETIME_SECONDS", 28_800
                    ),
                    "browser_session_capacity": source.get("BROWSER_SESSION_CAPACITY", 64),
                }
            )

        try:
            settings = cls.model_validate(values)
        except ValueError as exc:
            raise ConfigurationError("Application configuration is invalid.") from exc

        if settings.environment in {"production", "prod"} and not settings.api_access_token:
            raise ConfigurationError("API_ACCESS_TOKEN is required when APP_ENV is production.")
        if "*" in settings.allowed_cors_origins:
            raise ConfigurationError("Wildcard CORS origins are not permitted for this API.")

        return settings


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide immutable settings instance."""

    return Settings.from_environment()
