"""Gemini AI ticket classifier with strict JSON output and Pydantic retry validation."""

import json
import os
import time
from typing import Tuple

from google import genai
from google.genai import types
from pydantic import ValidationError

from models.ticket_schema import AITriageResponse

# Single reusable prompt enforcing strict JSON output matching AITriageResponse
TRIAGE_PROMPT_TEMPLATE = """You are an expert Customer Support Triage Specialist serving fast-food outlets, e-commerce retailers, and fintech platforms.

Analyze the customer support ticket below and return ONLY a single valid JSON object with NO markdown fences, NO extra text, and NO explanations.

Required JSON keys and exact allowed values:
1. "category": Must be ONE of:
   - "Billing" (invoices, overcharges, duplicate charges, subscription billing, tax receipts)
   - "Refund" (refund requests, missing refunds, return-to-refund status)
   - "Payment" (declined cards, failed UPI/bank transfers, checkout payment errors, OTP/3DS failures)
   - "Delivery" (late delivery, missing items, wrong address, courier issues, cold/spilled food delivery)
   - "Product Issue" (defective item, damaged goods, spoiled/wrong food item, broken hardware)
   - "Account" (login failure, locked account, KYC verification, password reset, unauthorized access)
   - "Technical Support" (app crash, website bug, API/webhook error, 500 error, checkout button broken)
   - "Other" (general feedback, praise, feature requests, partnership inquiries)

2. "priority": Must be ONE of:
   - "P1" (Critical: unauthorized charge/fraud, complete service outage, severe food safety/allergy issue, large sum stuck, account takeover)
   - "P2" (High: failed payment blocking urgent order, double charge, missing/wrong delivery, non-working product, locked account)
   - "P3" (Medium: standard refund status check, delayed non-urgent shipment, minor app bug, invoice copy request)
   - "P4" (Low: general question, positive feedback, feature suggestion, routine profile update)

3. "sentiment": Must be ONE of:
   - "Positive"
   - "Neutral"
   - "Frustrated"
   - "Angry"

4. "assigned_team": Must map consistently to ONE of:
   - "Billing & Finance" (use for Billing, Refund, Payment)
   - "Logistics & Fulfillment" (use for Delivery)
   - "Product Quality & Returns" (use for Product Issue)
   - "Account & Security" (use for Account)
   - "Technical Engineering" (use for Technical Support)
   - "General Support" (use for Other)

5. "drafted_reply": A polite, empathetic, specific first-response email/message (2-4 sentences) addressing the customer's issue and next steps without inventing fake order numbers or fake policy promises.

Customer Ticket:
\"\"\"{ticket_text}\"\"\"

Return ONLY valid JSON:
"""


class TicketClassificationError(Exception):
    """Raised when Gemini output fails API call or Pydantic validation after retries."""


def _clean_json_text(raw_text: str) -> str:
    """Strip accidental markdown code fences if the model includes them."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned


def classify_ticket(
    ticket_text: str,
    max_retries: int = 3,
    retry_delay_seconds: float = 1.0,
    model_override: str = "",
) -> Tuple[AITriageResponse, int]:
    """
    Classify a single support ticket using Gemini and validate with Pydantic.

    Returns:
        Tuple of (validated AITriageResponse, attempts_used)

    Raises:
        TicketClassificationError if API key is missing or all retries fail.
    """
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise TicketClassificationError(
            "GEMINI_API_KEY is not configured. Set it in your .env file."
        )

    model_name = (
        model_override.strip()
        or os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    )
    client = genai.Client(api_key=api_key)
    prompt = TRIAGE_PROMPT_TEMPLATE.format(ticket_text=ticket_text)

    last_error = "Unknown classification failure"

    for attempt in range(1, max_retries + 1):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                ),
            )
            raw_text = response.text or ""
            if not raw_text.strip():
                raise ValueError("Gemini returned an empty response.")

            cleaned_json = _clean_json_text(raw_text)
            # Parse JSON explicitly first so malformed syntax is clearly reported
            parsed_dict = json.loads(cleaned_json)
            validated = AITriageResponse.model_validate(parsed_dict)
            return validated, attempt

        except (json.JSONDecodeError, ValidationError, ValueError) as exc:
            last_error = f"Validation failed on attempt {attempt}: {exc}"
        except Exception as exc:
            last_error = f"Gemini API error on attempt {attempt}: {exc}"

        if attempt < max_retries:
            is_rate_limit = "429" in last_error or "RESOURCE_EXHAUSTED" in last_error
            wait_seconds = 30.0 if is_rate_limit else (retry_delay_seconds * attempt)
            time.sleep(wait_seconds)

    raise TicketClassificationError(
        f"Ticket classification failed after {max_retries} attempts. Last error: {last_error}"
    )
