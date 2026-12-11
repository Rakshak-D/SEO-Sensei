"""Public request schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints
from typing_extensions import Annotated


ANALYSIS_BUDGET_HEADER = "X-SEO-Analysis-Budget-Ms"
ANALYSIS_BUDGET_MAX_MS = 120_000
BoundedText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
KeywordText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class URLAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: Annotated[HttpUrl, Field(max_length=2_048)]
    include_ai_recommendations: bool = False


class BrowserURLAnalysisRequest(BaseModel):
    """Strict URL-only request for the separately authenticated browser API."""

    model_config = ConfigDict(extra="forbid")

    url: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2_048)] = Field(
        json_schema_extra={"format": "uri"}
    )


class GuestURLAnalysisRequest(BaseModel):
    """Strict URL-only request for anonymous deterministic analysis."""

    model_config = ConfigDict(extra="forbid")

    url: Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2_048)] = Field(
        json_schema_extra={"format": "uri"}
    )
    challenge_token: (
        Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=2_048)] | None
    ) = None


class ArticleGenerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    topic: Annotated[BoundedText, Field(max_length=500)]
    keywords: list[KeywordText] = Field(default_factory=list, max_length=20)
    tone: Literal["professional", "friendly", "authoritative", "witty", "conversational"]


class SEOBoostRequest(BaseModel):
    """Request a suggestion from server-generated deterministic findings."""

    model_config = ConfigDict(extra="forbid")

    url: Annotated[HttpUrl, Field(max_length=2_048)]
