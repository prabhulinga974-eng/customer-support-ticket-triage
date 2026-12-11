"""Pydantic validation schemas for customer support ticket input and AI triage output."""

from typing import Literal
from pydantic import BaseModel, Field, field_validator

AllowedCategory = Literal[
    "Billing",
    "Refund",
    "Payment",
    "Delivery",
    "Product Issue",
    "Account",
    "Technical Support",
    "Other",
]

AllowedPriority = Literal["P1", "P2", "P3", "P4"]

AllowedSentiment = Literal["Positive", "Neutral", "Frustrated", "Angry"]

AllowedTeam = Literal[
    "Billing & Finance",
    "Logistics & Fulfillment",
    "Product Quality & Returns",
    "Account & Security",
    "Technical Engineering",
    "General Support",
]


class TicketInput(BaseModel):
    """Validates incoming raw support ticket text before AI classification."""

    ticket_text: str = Field(
        ...,
        min_length=10,
        max_length=4000,
        description="Customer complaint or support message text.",
    )

    @field_validator("ticket_text")
    @classmethod
    def strip_and_validate_text(cls, value: str) -> str:
        cleaned = " ".join(value.strip().split())
        if len(cleaned) < 10:
            raise ValueError(
                "Ticket text must contain at least 10 meaningful characters."
            )
        return cleaned


class AITriageResponse(BaseModel):
    """Strict schema enforced on the JSON returned by Gemini."""

    category: AllowedCategory
    priority: AllowedPriority
    sentiment: AllowedSentiment
    assigned_team: AllowedTeam
    drafted_reply: str = Field(..., min_length=20, max_length=1500)

    @field_validator("drafted_reply")
    @classmethod
    def validate_reply(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 20:
            raise ValueError("Drafted reply is too short to be helpful.")
        return cleaned


class TicketRecord(AITriageResponse):
    """Full persisted ticket record including generated ticket_id and metadata."""

    ticket_id: str
    ticket_text: str
    created_at: str
    source: Literal["single", "csv"] = "single"
