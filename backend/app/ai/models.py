"""Typed contracts at the AI service boundary."""

from __future__ import annotations

from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated


AI_RECOMMENDATIONS_TIMEOUT_MESSAGE = "AI recommendations timed out. Deterministic findings remain available."


class RecommendationPriority(StrEnum):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


class AIRecommendationState(StrEnum):
    AVAILABLE = "available"
    UNAVAILABLE = "unavailable"
    TIMED_OUT = "timed_out"
    INVALID_RESPONSE = "invalid_response"
    CONFIGURATION_ERROR = "configuration_error"


RecommendationText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2_000)]


class SEORecommendation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    issue: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
    explanation: RecommendationText
    priority: RecommendationPriority
    recommendation: RecommendationText
    evidence: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1_000)] = ""


class GroundedRecommendation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    check_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    explanation: RecommendationText
    priority: RecommendationPriority
    recommendation: RecommendationText


class SEORecommendationsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    recommendations: list[GroundedRecommendation] = Field(default_factory=list, max_length=10)


class AIRecommendationsResult(BaseModel):
    """Safe optional AI state returned alongside deterministic analysis."""

    model_config = ConfigDict(extra="forbid")

    state: AIRecommendationState
    recommendations: list[SEORecommendation] = Field(default_factory=list, max_length=10)
    message: Annotated[str, StringConstraints(max_length=300)] | None = None


class CopyDraft(BaseModel):
    """One proposed title or description, tied to a supplied page by position."""

    model_config = ConfigDict(extra="forbid")

    page: int = Field(ge=0, le=50)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]
    source_quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]


class CopyDraftsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    drafts: list[CopyDraft] = Field(default_factory=list, max_length=12)


class SiteClaim(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
    page: int = Field(ge=0, le=100)
    source_quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]


class SiteAnswerResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=900)]
    claims: list[SiteClaim] = Field(default_factory=list, max_length=12)


class FixAdviceResponse(BaseModel):
    """Help with one observed issue, written for the platform the owner uses."""

    model_config = ConfigDict(extra="forbid")

    meaning: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=900)]
    steps: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]] = Field(
        min_length=1, max_length=8
    )


class PlannedIssue(BaseModel):
    model_config = ConfigDict(extra="forbid")

    issue: int = Field(ge=0, le=60)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]


class PlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan: list[PlannedIssue] = Field(min_length=1, max_length=12)


class ArticleGenerationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50_000)]
    seo_suggestions: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2_000)]] = (
        Field(
            default_factory=list,
            max_length=10,
        )
    )


class SEOBoostResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    suggested_description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=320)]
