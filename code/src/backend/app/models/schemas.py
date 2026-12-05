from pydantic import BaseModel, Field
from typing import List, Optional, Literal, Dict, Any
from datetime import datetime, timezone
import uuid


PriorityLevel = Literal["low", "medium", "high", "critical"]
StatusLevel = Literal["open", "in_progress", "resolved", "flagged"]


class ItemBase(BaseModel):
    title: str = Field(..., min_length=2, max_length=140)
    category: str = Field(default="General", max_length=60)
    priority: PriorityLevel = "medium"
    status: StatusLevel = "open"
    score: int = Field(default=72, ge=0, le=100)
    owner: str = Field(default="Unassigned", max_length=60)
    submitted_by: str = Field(default="user@demo.dev", max_length=120)
    organization: str = Field(default="Accounts Payable", max_length=80)
    summary: str = Field(default="", max_length=2000)
    tags: List[str] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class ItemCreate(ItemBase):
    pass


class ItemUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=140)
    category: Optional[str] = None
    priority: Optional[PriorityLevel] = None
    status: Optional[StatusLevel] = None
    score: Optional[int] = Field(default=None, ge=0, le=100)
    owner: Optional[str] = None
    submitted_by: Optional[str] = None
    organization: Optional[str] = None
    summary: Optional[str] = None
    tags: Optional[List[str]] = None
    metadata: Optional[Dict[str, Any]] = None


class Item(ItemBase):
    id: str = Field(default_factory=lambda: f"REC-{uuid.uuid4().hex[:6].upper()}")
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class HealthResponse(BaseModel):
    status: str
    app_name: str
    environment: str
    uptime_seconds: float
    ai_provider: str
    mock_mode: bool
    record_count: int
    allow_demo_role_switch: bool = True
    features: Dict[str, bool] = Field(default_factory=dict)


class MetricPoint(BaseModel):
    label: str
    value: int
    secondary: int = 0


class DashboardMetrics(BaseModel):
    total_records: int
    critical_count: int
    avg_score: float
    resolved_rate: float
    trend: List[MetricPoint]
    by_category: List[MetricPoint]


class AIAnalyzeRequest(BaseModel):
    text: str = Field(..., min_length=3, max_length=15000)
    domain: str = Field(default="General Intelligence")
    item_id: Optional[str] = None
    force_mock: bool = False


class AIFinding(BaseModel):
    title: str
    severity: Literal["info", "low", "medium", "high", "critical"]
    detail: str


class AIAnalyzeResponse(BaseModel):
    provider: str
    headline: str
    executive_summary: str
    confidence: int = Field(..., ge=0, le=100)
    risk_score: int = Field(..., ge=0, le=100)
    sentiment_or_verdict: str
    key_findings: List[AIFinding]
    recommended_actions: List[str]
    tags: List[str]
    latency_ms: int


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AIChatRequest(BaseModel):
    messages: List[ChatMessage]
    context: Optional[str] = None
    domain: str = "General Intelligence"
    force_mock: bool = False
