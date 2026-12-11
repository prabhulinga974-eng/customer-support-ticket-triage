"""Flask backend for the AI-Powered Customer Support Ticket Triage System."""

from datetime import datetime, timezone
import os
import sqlite3
import uuid
from typing import Any, Dict, List

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request
import pandas as pd
from pydantic import ValidationError
from werkzeug.exceptions import RequestEntityTooLarge

from models.ticket_schema import TicketInput
from services.ai_classifier import TicketClassificationError, classify_ticket

load_dotenv()

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_PATH = os.getenv(
    "DATABASE_PATH", os.path.join(BASE_DIR, "database", "tickets.db")
)
MAX_UPLOAD_MB = int(os.getenv("MAX_CONTENT_LENGTH_MB", "2"))
ALLOWED_EXTENSIONS = {".csv"}
MAX_CSV_ROWS = 60

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", os.urandom(24))
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD_MB * 1024 * 1024


def get_db_connection() -> sqlite3.Connection:
    """Create a SQLite connection with row dictionary access."""
    os.makedirs(os.path.dirname(DATABASE_PATH), exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create the tickets table if it does not already exist."""
    with get_db_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS tickets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ticket_id TEXT NOT NULL UNIQUE,
                ticket_text TEXT NOT NULL,
                category TEXT NOT NULL,
                priority TEXT NOT NULL,
                sentiment TEXT NOT NULL,
                assigned_team TEXT NOT NULL,
                drafted_reply TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'single',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def generate_ticket_id() -> str:
    """Generate a unique human-readable ticket identifier."""
    return f"TKT-{uuid.uuid4().hex[:6].upper()}"


def save_ticket_record(
    ticket_text: str,
    classification: Dict[str, Any],
    source: str = "single",
) -> Dict[str, Any]:
    """Persist a validated, classified ticket to SQLite and return the saved record."""
    ticket_id = generate_ticket_id()
    created_at = datetime.now(timezone.utc).isoformat()

    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO tickets (
                ticket_id, ticket_text, category, priority,
                sentiment, assigned_team, drafted_reply, source, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ticket_id,
                ticket_text,
                classification["category"],
                classification["priority"],
                classification["sentiment"],
                classification["assigned_team"],
                classification["drafted_reply"],
                source,
                created_at,
            ),
        )
        conn.commit()

    return {
        "ticket_id": ticket_id,
        "ticket_text": ticket_text,
        "category": classification["category"],
        "priority": classification["priority"],
        "sentiment": classification["sentiment"],
        "assigned_team": classification["assigned_team"],
        "drafted_reply": classification["drafted_reply"],
        "source": source,
        "created_at": created_at,
    }


@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(_error: RequestEntityTooLarge):
    return (
        jsonify(
            {
                "error": f"Uploaded file exceeds the {MAX_UPLOAD_MB} MB size limit."
            }
        ),
        413,
    )


@app.route("/")
def index():
    """Serve the main support triage dashboard."""
    return render_template("index.html")


@app.route("/api/health", methods=["GET"])
def health_check():
    """Simple service health endpoint for deployment checks."""
    return jsonify({"status": "ok"}), 200


@app.route("/api/tickets", methods=["POST"])
def create_ticket():
    """Classify and store a single customer support ticket."""
    payload = request.get_json(silent=True)
    if not payload or not isinstance(payload, dict):
        return jsonify({"error": "Invalid JSON request body."}), 400

    try:
        validated_input = TicketInput.model_validate(payload)
    except ValidationError as exc:
        first_err = exc.errors()[0].get("msg", "Invalid ticket input.")
        return jsonify({"error": first_err}), 400

    try:
        ai_result, attempts = classify_ticket(validated_input.ticket_text)
    except TicketClassificationError as exc:
        return jsonify({"error": str(exc)}), 502

    record = save_ticket_record(
        ticket_text=validated_input.ticket_text,
        classification=ai_result.model_dump(),
        source="single",
    )
    record["attempts"] = attempts
    return jsonify({"ticket": record}), 201


@app.route("/api/tickets/csv", methods=["POST"])
def upload_csv_tickets():
    """Validate, parse, classify, and persist bulk tickets from a CSV upload."""
    if "file" not in request.files:
        return jsonify({"error": "No CSV file was attached in the request."}), 400

    uploaded_file = request.files["file"]
    filename = (uploaded_file.filename or "").strip()
    if not filename:
        return jsonify({"error": "Uploaded file must have a valid filename."}), 400

    _, ext = os.path.splitext(filename.lower())
    if ext not in ALLOWED_EXTENSIONS:
        return jsonify({"error": "Only .csv files are permitted."}), 400

    try:
        df = pd.read_csv(uploaded_file)
    except Exception as exc:
        return jsonify({"error": f"Unable to parse CSV file: {exc}"}), 400

    if df.empty:
        return jsonify({"error": "Uploaded CSV file contains no rows."}), 400

    if len(df) > MAX_CSV_ROWS:
        return (
            jsonify(
                {
                    "error": (
                        f"CSV contains {len(df)} rows. Please upload at most "
                        f"{MAX_CSV_ROWS} tickets per batch."
                    )
                }
            ),
            400,
        )

    # Normalize column names to find the ticket text column safely
    normalized_cols = {col.strip().lower(): col for col in df.columns}
    candidate_keys = [
        "ticket_text",
        "complaint",
        "message",
        "description",
        "ticket",
        "text",
    ]
    text_col = next(
        (normalized_cols[key] for key in candidate_keys if key in normalized_cols),
        None,
    )
    if not text_col:
        return (
            jsonify(
                {
                    "error": (
                        "CSV must contain a 'ticket_text' (or 'complaint' / 'message') column."
                    )
                }
            ),
            400,
        )

    processed_tickets: List[Dict[str, Any]] = []
    row_errors: List[Dict[str, Any]] = []

    for idx, row in df.iterrows():
        row_number = int(idx) + 2  # Account for 1-based indexing and CSV header
        raw_text = "" if pd.isna(row[text_col]) else str(row[text_col])

        try:
            validated_input = TicketInput(ticket_text=raw_text)
            bulk_model = os.getenv("GEMINI_BULK_MODEL", "gemini-3.5-flash-lite")
            ai_result, _attempts = classify_ticket(
                validated_input.ticket_text, model_override=bulk_model
            )
            saved = save_ticket_record(
                ticket_text=validated_input.ticket_text,
                classification=ai_result.model_dump(),
                source="csv",
            )
            processed_tickets.append(saved)
        except ValidationError as exc:
            row_errors.append(
                {
                    "row": row_number,
                    "error": exc.errors()[0].get("msg", "Invalid ticket text"),
                }
            )
        except TicketClassificationError as exc:
            row_errors.append({"row": row_number, "error": str(exc)})

    return (
        jsonify(
            {
                "processed_count": len(processed_tickets),
                "failed_count": len(row_errors),
                "tickets": processed_tickets,
                "errors": row_errors,
            }
        ),
        200 if processed_tickets else 400,
    )


@app.route("/api/tickets", methods=["GET"])
def get_tickets():
    """Retrieve processed tickets with optional category, priority, and search filters."""
    category = request.args.get("category", "").strip()
    priority = request.args.get("priority", "").strip()
    sentiment = request.args.get("sentiment", "").strip()
    search = request.args.get("search", "").strip()

    query = "SELECT * FROM tickets WHERE 1=1"
    params: List[Any] = []

    if category and category != "All":
        query += " AND category = ?"
        params.append(category)

    if priority and priority != "All":
        query += " AND priority = ?"
        params.append(priority)

    if sentiment and sentiment != "All":
        query += " AND sentiment = ?"
        params.append(sentiment)

    if search:
        query += " AND (ticket_text LIKE ? OR ticket_id LIKE ? OR assigned_team LIKE ?)"
        like_term = f"%{search}%"
        params.extend([like_term, like_term, like_term])

    query += " ORDER BY id DESC"

    with get_db_connection() as conn:
        rows = conn.execute(query, params).fetchall()

    tickets = [dict(row) for row in rows]
    return jsonify({"tickets": tickets, "count": len(tickets)}), 200


@app.route("/api/stats", methods=["GET"])
def get_stats():
    """Return aggregated ticket analytics for Chart.js dashboard visualizations."""
    with get_db_connection() as conn:
        total = conn.execute("SELECT COUNT(*) FROM tickets").fetchone()[0]
        p1_count = conn.execute(
            "SELECT COUNT(*) FROM tickets WHERE priority = 'P1'"
        ).fetchone()[0]
        urgent_count = conn.execute(
            "SELECT COUNT(*) FROM tickets WHERE priority IN ('P1', 'P2')"
        ).fetchone()[0]
        negative_sentiment = conn.execute(
            "SELECT COUNT(*) FROM tickets WHERE sentiment IN ('Frustrated', 'Angry')"
        ).fetchone()[0]

        cat_rows = conn.execute(
            "SELECT category, COUNT(*) AS count FROM tickets GROUP BY category ORDER BY count DESC"
        ).fetchall()
        pri_rows = conn.execute(
            "SELECT priority, COUNT(*) AS count FROM tickets GROUP BY priority ORDER BY priority ASC"
        ).fetchall()
        sent_rows = conn.execute(
            "SELECT sentiment, COUNT(*) AS count FROM tickets GROUP BY sentiment ORDER BY count DESC"
        ).fetchall()
        team_rows = conn.execute(
            "SELECT assigned_team, COUNT(*) AS count FROM tickets GROUP BY assigned_team ORDER BY count DESC"
        ).fetchall()

    return (
        jsonify(
            {
                "total_tickets": total,
                "p1_count": p1_count,
                "urgent_count": urgent_count,
                "negative_sentiment_count": negative_sentiment,
                "by_category": {row["category"]: row["count"] for row in cat_rows},
                "by_priority": {row["priority"]: row["count"] for row in pri_rows},
                "by_sentiment": {row["sentiment"]: row["count"] for row in sent_rows},
                "by_team": {row["assigned_team"]: row["count"] for row in team_rows},
            }
        ),
        200,
    )


init_db()

if __name__ == "__main__":
    port = int(os.getenv("PORT", "5000"))
    debug_mode = os.getenv("FLASK_DEBUG", "0") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug_mode)
