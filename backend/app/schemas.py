from datetime import datetime
from typing import Any

from pydantic import BaseModel, EmailStr, Field


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str = ""


class LoginBody(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    email: str
    full_name: str

    model_config = {"from_attributes": True}


class VideoOut(BaseModel):
    id: int
    filename: str
    status: str
    threat_score: float
    threats: list[str]
    summary: str
    needs_review: bool
    auto_resolved: bool
    alert_sent: bool
    media_withheld: bool = False
    created_at: datetime
    processed_at: datetime | None
    detections: list[dict[str, Any]] = Field(default_factory=list)

    model_config = {"from_attributes": True}


class StreamCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    source_url: str = Field(min_length=1, max_length=2048)


class StreamOut(BaseModel):
    id: int
    name: str
    source_url: str
    active: bool
    threat_score: float
    threats: list[str]
    last_frame_summary: str
    last_event_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ModerationOut(BaseModel):
    id: int
    video_id: int
    status: str
    reviewer_notes: str
    decision: str | None
    filename: str
    threat_score: float
    threats: list[str]
    summary: str
    created_at: datetime

    model_config = {"from_attributes": True}


class ModerationDecision(BaseModel):
    decision: str = Field(pattern="^(approve|reject|escalate)$")
    reviewer_notes: str = ""


class DashboardStats(BaseModel):
    videos_processed: int
    active_alerts: int
    auto_resolved: int
    avg_threat_score: float


class RiskBucket(BaseModel):
    label: str
    count: int


class ActivityPoint(BaseModel):
    hour: str
    videos_processed: int
    threats_detected: int
    alerts_sent: int


class DashboardBundle(BaseModel):
    stats: DashboardStats
    risk_distribution: list[RiskBucket]
    activity_24h: list[ActivityPoint]
    live_feed: list[dict]


class AnalyticsInsights(BaseModel):
    videos_total: int
    videos_completed: int
    videos_pending: int
    threat_label_counts: dict[str, int]
    avg_threat_score_completed: float
    alerts_triggered: int
    auto_resolved_count: int
    needs_review_count: int


class FocusRule(BaseModel):
    keyword: str = Field(min_length=1, max_length=200)
    alert_threshold: float = Field(default=60.0, ge=0.0, le=100.0)


class ThreatPolicyOut(BaseModel):
    focus_rules: list[FocusRule]
    ignore_items: list[str]
    default_alert_threshold: float = Field(ge=0.0, le=100.0)


class ThreatPolicyUpdate(BaseModel):
    focus_rules: list[FocusRule] = Field(default_factory=list, max_length=30)
    ignore_items: list[str] = Field(default_factory=list, max_length=50)
    default_alert_threshold: float = Field(default=60.0, ge=0.0, le=100.0)


class BrowserAnalyzeBody(BaseModel):
    image_base64: str = Field(
        min_length=1, description="Raw base64 or data:image/jpeg;base64,..."
    )
    label: str = Field(default="This device", max_length=200)


class BrowserCameraAnalysisOut(BaseModel):
    threat_score: float
    threats: list[str]
    summary: str
    needs_human_review: bool
    user_alert_triggered: bool
    matched_focus_keywords: list[str] = Field(default_factory=list)
    media_withheld: bool = False
