"""Run accuracy evaluation against 20 hand-labelled customer support tickets."""

import json
import os
import sys
import time
from typing import Dict, List

from dotenv import load_dotenv
import pandas as pd

# Ensure project root is importable when running `python tests/test_accuracy.py`
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from services.ai_classifier import TicketClassificationError, classify_ticket

load_dotenv(os.path.join(PROJECT_ROOT, ".env"))

TEST_CSV_PATH = os.path.join(PROJECT_ROOT, "tests", "test_tickets.csv")
REPORT_PATH = os.path.join(PROJECT_ROOT, "tests", "accuracy_report.json")


def evaluate_accuracy() -> Dict[str, object]:
    """Run Gemini classifier on all test tickets and calculate per-field accuracy."""
    df = pd.read_csv(TEST_CSV_PATH)
    total = len(df)
    if total == 0:
        raise RuntimeError("tests/test_tickets.csv is empty.")

    correct_counts = {
        "category": 0,
        "priority": 0,
        "sentiment": 0,
        "assigned_team": 0,
    }
    detailed_results: List[Dict[str, object]] = []
    failed_count = 0

    for index, row in df.iterrows():
        ticket_text = str(row["ticket_text"])
        expected = {
            "category": str(row["expected_category"]).strip(),
            "priority": str(row["expected_priority"]).strip(),
            "sentiment": str(row["expected_sentiment"]).strip(),
            "assigned_team": str(row["expected_assigned_team"]).strip(),
        }

        try:
            bulk_model = os.getenv("GEMINI_BULK_MODEL", "gemini-3.5-flash-lite")
            prediction, attempts = classify_ticket(
                ticket_text, model_override=bulk_model
            )
            predicted = {
                "category": prediction.category,
                "priority": prediction.priority,
                "sentiment": prediction.sentiment,
                "assigned_team": prediction.assigned_team,
            }

            matches = {}
            for field in correct_counts:
                is_match = predicted[field] == expected[field]
                matches[field] = is_match
                if is_match:
                    correct_counts[field] += 1

            detailed_results.append(
                {
                    "index": int(index) + 1,
                    "ticket_text": ticket_text,
                    "expected": expected,
                    "predicted": predicted,
                    "matches": matches,
                    "attempts": attempts,
                    "status": "ok",
                }
            )
            print(
                f"[{index + 1:02d}/{total}] "
                f"Cat={predicted['category']}({ 'OK' if matches['category'] else 'MISS' }) "
                f"Pri={predicted['priority']}({ 'OK' if matches['priority'] else 'MISS' }) "
                f"Sent={predicted['sentiment']}({ 'OK' if matches['sentiment'] else 'MISS' }) "
                f"Team={predicted['assigned_team']}({ 'OK' if matches['assigned_team'] else 'MISS' })"
            )
        except TicketClassificationError as exc:
            failed_count += 1
            detailed_results.append(
                {
                    "index": int(index) + 1,
                    "ticket_text": ticket_text,
                    "expected": expected,
                    "error": str(exc),
                    "status": "error",
                }
            )
            print(f"[{index + 1:02d}/{total}] ERROR: {exc}")

        if int(index) < total - 1:
            time.sleep(4.2)

    accuracy = {
        field: round((count / total) * 100.0, 2)
        for field, count in correct_counts.items()
    }
    overall_accuracy = round(sum(accuracy.values()) / len(accuracy), 2)

    report = {
        "total_tickets": total,
        "failed_predictions": failed_count,
        "correct_counts": correct_counts,
        "accuracy_percent": accuracy,
        "overall_average_accuracy_percent": overall_accuracy,
        "results": detailed_results,
    }

    with open(REPORT_PATH, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2)

    print("\n=== MEASURED ACCURACY SUMMARY ===")
    for field, pct in accuracy.items():
        print(f"  {field:15s}: {correct_counts[field]}/{total} ({pct:.2f}%)")
    print(f"  {'overall_avg':15s}: {overall_accuracy:.2f}%")
    print(f"Saved full report to {REPORT_PATH}")
    return report


if __name__ == "__main__":
    evaluate_accuracy()
