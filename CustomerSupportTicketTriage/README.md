# AI-Powered Customer Support Ticket Triage System

An automated full-stack customer support triage and analytics web application built with **Python Flask**, **Gemini API (`google-genai`)**, **Pydantic v2**, **SQLite**, **Pandas**, and **Chart.js**.

---

## 1. Problem Statement

Support operations at fast-food chains, e-commerce retailers, and fintech platforms receive hundreds of unstructured complaints daily—ranging from double-billed orders and failed UPI transfers to delayed deliveries and account takeovers. Manual reading, prioritization, and routing slow down response times and let critical P1 incidents sit behind routine inquiries.

---

## 2. Objectives

- Automatically classify incoming support tickets into **8 predefined categories**: `Billing`, `Refund`, `Payment`, `Delivery`, `Product Issue`, `Account`, `Technical Support`, and `Other`.
- Assign urgency levels (**P1 Critical**, **P2 High**, **P3 Medium**, **P4 Low**).
- Detect customer emotional sentiment (**Positive**, **Neutral**, **Frustrated**, **Angry**).
- Route tickets to the appropriate specialist queue (**6 deterministic teams**).
- Draft a polite, context-aware first reply for agents to review and send.
- Support both **single-ticket triage** and **bulk CSV uploads** with strict input and file validation.
- Persist all processed tickets in **SQLite** and visualize volume breakdowns using **Chart.js**.
- Benchmark classification quality against **20 hand-labelled test tickets** without fabricating metrics.

---

## 3. Technology Stack & Engineering Justification

| Layer | Technology | Technical Justification |
| :--- | :--- | :--- |
| **Backend** | Python 3.11 + Flask | Lightweight, modular micro-framework ideal for REST APIs, clear request validation, and rapid local + cloud deployment. |
| **AI Engine** | Google Gemini API (`google-genai`) | Supports native JSON output (`response_mime_type="application/json"`) and low-latency reasoning for multi-field classification and reply drafting. |
| **Validation** | Pydantic v2 | Enforces strict Python type contracts and `Literal` enum constraints on both incoming user input and AI-generated JSON before database writes. |
| **Database** | SQLite (`sqlite3`) | Zero-configuration, serverless relational persistence built into Python's standard library; stores data durably on disk (`database/tickets.db`) with parameterized SQL. |
| **CSV Processing** | Pandas | Reliable RFC-4180 CSV parsing, column normalization, missing-value detection, and row-by-row error reporting. |
| **Frontend** | HTML5, CSS3, Vanilla JS, Chart.js | Zero build-step frontend served directly by Flask templates; Chart.js provides responsive bar and doughnut analytics charts. |

---

## 4. System Architecture & Data Flow

```text
[Browser UI: HTML5 + CSS3 + JS + Chart.js]
        │
        ├── POST /api/tickets        (Single complaint JSON)
        ├── POST /api/tickets/csv    (Multipart .csv file <= 2 MB)
        ├── GET  /api/tickets        (Filtered queue query)
        └── GET  /api/stats          (Dashboard chart aggregations)
        │
        ▼
[Flask Backend: app.py]
        │  1. Validates input / file extension / size / Pandas columns
        │  2. Calls classify_ticket() in services/ai_classifier.py
        ▼
[Gemini API + Pydantic Validation Layer]
        │  1. Sends single reusable prompt requesting strict JSON
        │  2. Parses JSON & validates with AITriageResponse (Pydantic)
        │  3. Retries safely up to 3 times on malformed JSON or 429 limits
        ▼
[SQLite Database: database/tickets.db]
        │  Parameterized SQL INSERT / SELECT / GROUP BY
```

---

## 5. Project Folder Structure

```text
CustomerSupportTicketTriage/
├── app.py                     # Flask application, routes, SQLite CRUD, CSV upload handler
├── requirements.txt           # Python dependencies
├── Procfile                   # Gunicorn production entry point
├── render.yaml                # Render cloud deployment blueprint
├── .env.example               # Environment variable template (no real keys)
├── .gitignore                 # Excludes .env, venv/, __pycache__/, and *.db files
├── README.md                  # Full documentation, Windows 11 commands, and viva guide
├── database/
│   └── .gitkeep               # Holds SQLite database/tickets.db at runtime
├── data/
│   └── sample_tickets.csv     # 36 realistic sample customer complaints
├── models/
│   ├── __init__.py
│   └── ticket_schema.py       # Pydantic TicketInput & AITriageResponse schemas
├── services/
│   ├── __init__.py
│   └── ai_classifier.py       # Reusable Gemini prompt, JSON cleanup, and retry loop
├── templates/
│   └── index.html             # Responsive support operations dashboard
├── static/
│   ├── style.css              # Clean SaaS dashboard styling
│   └── script.js              # Fetch API calls, filters, and Chart.js rendering
└── tests/
    ├── test_tickets.csv       # 20 hand-labelled ground-truth evaluation tickets
    └── test_accuracy.py       # Automated accuracy benchmark script
```

---

## 6. Windows 11 Installation & Run Instructions

Open **PowerShell** or **Command Prompt** inside `CustomerSupportTicketTriage`:

```powershell
# 1. Create and activate a Python virtual environment
python -m venv venv
venv\Scripts\activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Create your local .env file from the template
copy .env.example .env
```

Open `.env` in Notepad or VS Code and set your real Gemini API key:

```env
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
SECRET_KEY=any_random_secret_string
```

Start the Flask server:

```powershell
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

To run the 20-ticket accuracy benchmark:

```powershell
python tests\test_accuracy.py
```

---

## 7. API Endpoint Documentation

| Method | Endpoint | Purpose | Request / Query Parameters |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Serves the web dashboard | — |
| `GET` | `/api/health` | Service health check | — |
| `POST` | `/api/tickets` | Classify and store a single ticket | JSON `{ "ticket_text": "..." }` |
| `POST` | `/api/tickets/csv` | Bulk classify tickets from CSV | Multipart `file` (`.csv`, max 2 MB, max 60 rows) |
| `GET` | `/api/tickets` | Retrieve filtered tickets | `?category=...&priority=...&sentiment=...&search=...` |
| `GET` | `/api/stats` | Aggregated counts for Chart.js | — |

---

## 8. Security & Safety Controls

- **Secret Protection**: `GEMINI_API_KEY` is read exclusively on the backend via `os.getenv()` and `python-dotenv`. `.env` is excluded in `.gitignore`.
- **No Frontend Key Exposure**: Browser JavaScript calls Flask `/api/*` routes only.
- **Upload Hardening**: Flask enforces `MAX_CONTENT_LENGTH` (2 MB), rejects non-`.csv` extensions, caps batch rows at 60, and validates every cell with Pydantic `TicketInput`.
- **SQL Injection Prevention**: Every SQLite query uses parameterized `?` placeholders.
- **Strict AI Output Validation**: `AITriageResponse` rejects unexpected categories, priorities, sentiments, or team names and retries safely up to 3 attempts.

---

## 9. Measured Accuracy Evaluation (20 Hand-Labelled Tickets)

Executed live against `tests/test_tickets.csv` using `gemini-3.5-flash-lite` with zero failed API predictions (`0/20` errors):

| Dimension | Correct / Total | Measured Accuracy |
| :--- | :---: | :---: |
| **Category** | 18 / 20 | **90.00%** |
| **Priority** | 18 / 20 | **90.00%** |
| **Sentiment** | 19 / 20 | **95.00%** |
| **Assigned Team** | 18 / 20 | **90.00%** |
| **Overall Mean Accuracy** | — | **91.25%** |

### Observed Mismatch Analysis (Edge Cases)
1. **Ticket #4** (Failed UPI debit of ₹4,800): Model assigned `P1` instead of `P2`, treating stuck bank funds as critical urgency.
2. **Ticket #6** (Cracked coffee maker tank): Model predicted `Frustrated` instead of `Angry`.
3. **Ticket #9** (October PDF invoice request): Model predicted `P4` instead of `P3`.
4. **Ticket #13** (Gluten-free allergy meal mixed with regular breaded chicken): Model classified as `Delivery` (`Logistics & Fulfillment`) instead of `Product Issue` (`Product Quality & Returns`), showing how kitchen/delivery handoffs overlap.
5. **Ticket #20** (How to update notification preferences): Model chose `Other` (`General Support`) instead of `Account` (`Account & Security`).

---

## 10. GitHub & Render Deployment

### Push to Public GitHub Repository

```powershell
git init
git add .
git status   # Confirm .env and *.db are NOT listed
git commit -m "Initial commit: AI Customer Support Ticket Triage System"
git branch -M main
git remote add origin https://github.com/<your-username>/customer-support-ticket-triage.git
git push -u origin main
```

### Deploy on Render (Free Web Service)

1. Push `CustomerSupportTicketTriage` to GitHub.
2. Create a new **Web Service** on [Render](https://render.com/) connected to your repository (or use the included `render.yaml`).
3. Set Build Command: `pip install -r requirements.txt`
4. Set Start Command: `gunicorn app:app --bind 0.0.0.0:$PORT --workers 2 --timeout 120`
5. Add Environment Variables in Render Dashboard: `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `SECRET_KEY`.
