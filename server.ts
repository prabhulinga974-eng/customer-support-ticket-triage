import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
import express from "express";
import JSZip from "jszip";
import Papa from "papaparse";
import { createServer as createViteServer } from "vite";
import {
  AITriageResponse,
  AITriageResponseSchema,
  ALLOWED_CATEGORIES,
  ALLOWED_PRIORITIES,
  ALLOWED_SENTIMENTS,
  ALLOWED_TEAMS,
  AccuracyReport,
  AccuracyRowResult,
  TicketInputSchema,
} from "./src/lib/triageSchema.ts";

dotenv.config();

const PORT = 3000;
const ROOT_DIR = process.cwd();
const FLASK_DIR = path.join(ROOT_DIR, "CustomerSupportTicketTriage");
const DB_DIR = path.join(FLASK_DIR, "database");
const DB_PATH = path.join(DB_DIR, "live_preview.db");
const SAMPLE_CSV_PATH = path.join(FLASK_DIR, "data", "sample_tickets.csv");
const TEST_CSV_PATH = path.join(FLASK_DIR, "tests", "test_tickets.csv");
const REPORT_CACHE_PATH = path.join(DB_DIR, "latest_accuracy_report.json");
const MAX_CSV_BYTES = 2 * 1024 * 1024;
const MAX_CSV_ROWS = 60;
const GEMINI_MODEL = "gemini-3.5-flash-lite";

fs.mkdirSync(DB_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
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
`);

const TRIAGE_PROMPT_TEMPLATE = `You are an expert Customer Support Triage Specialist serving fast-food outlets, e-commerce retailers, and fintech platforms.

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
"""{ticket_text}"""

Return ONLY valid JSON:`;

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please add it in Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function cleanJsonText(rawText: string): string {
  let cleaned = rawText.trim();
  if (cleaned.startsWith("```")) {
    const lines = cleaned.split("\n");
    if (lines.length && lines[0].startsWith("```")) {
      lines.shift();
    }
    if (lines.length && lines[lines.length - 1].trim() === "```") {
      lines.pop();
    }
    cleaned = lines.join("\n").trim();
  }
  return cleaned;
}

async function classifyTicketWithRetry(
  ticketText: string,
  maxRetries = 3,
  model = GEMINI_MODEL
): Promise<{ result: AITriageResponse; attempts: number }> {
  const ai = getGeminiClient();
  const prompt = TRIAGE_PROMPT_TEMPLATE.replace("{ticket_text}", ticketText);
  let lastError = "Unknown classification failure";

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                enum: [...ALLOWED_CATEGORIES],
              },
              priority: {
                type: Type.STRING,
                enum: [...ALLOWED_PRIORITIES],
              },
              sentiment: {
                type: Type.STRING,
                enum: [...ALLOWED_SENTIMENTS],
              },
              assigned_team: {
                type: Type.STRING,
                enum: [...ALLOWED_TEAMS],
              },
              drafted_reply: {
                type: Type.STRING,
              },
            },
            required: [
              "category",
              "priority",
              "sentiment",
              "assigned_team",
              "drafted_reply",
            ],
          },
        },
      });

      const rawText = response.text ?? "";
      if (!rawText.trim()) {
        throw new Error("Gemini returned an empty response.");
      }

      const parsedJson = JSON.parse(cleanJsonText(rawText));
      const validated = AITriageResponseSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new Error(
          validated.error.issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
            .join("; ")
        );
      }

      return { result: validated.data, attempts: attempt };
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : "Unknown validation error";
      if (attempt < maxRetries) {
        const isRateLimit =
          lastError.includes("429") || lastError.includes("RESOURCE_EXHAUSTED");
        let delayMs = 800 * attempt;
        if (isRateLimit) {
          const match = lastError.match(/"retryDelay"\s*:\s*"(\d+)s"/);
          const retrySeconds = match ? Number(match[1]) : 25;
          delayMs = Math.min(Math.max(retrySeconds + 2, 10), 60) * 1000;
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw new Error(
    `Classification failed after ${maxRetries} attempts. Last error: ${lastError}`
  );
}

function generateTicketId(): string {
  return `TKT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function insertTicket(
  ticketText: string,
  triage: AITriageResponse,
  source: "single" | "csv" | "sample"
) {
  const ticketId = generateTicketId();
  const createdAt = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO tickets (
      ticket_id, ticket_text, category, priority,
      sentiment, assigned_team, drafted_reply, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    ticketId,
    ticketText,
    triage.category,
    triage.priority,
    triage.sentiment,
    triage.assigned_team,
    triage.drafted_reply,
    source,
    createdAt
  );

  return {
    id: Number(info.lastInsertRowid),
    ticket_id: ticketId,
    ticket_text: ticketText,
    category: triage.category,
    priority: triage.priority,
    sentiment: triage.sentiment,
    assigned_team: triage.assigned_team,
    drafted_reply: triage.drafted_reply,
    source,
    created_at: createdAt,
  };
}

function collectFlaskProjectFiles(dirPath: string, baseDir = dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const collected: { relativePath: string; content: string }[] = [];

  for (const entry of entries) {
    if (
      entry.name === "__pycache__" ||
      entry.name === ".DS_Store" ||
      entry.name.endsWith(".db") ||
      entry.name === "live_preview.db" ||
      entry.name === "latest_accuracy_report.json"
    ) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collected.push(...collectFlaskProjectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      collected.push({
        relativePath: path.relative(baseDir, fullPath).replace(/\\/g, "/"),
        content: fs.readFileSync(fullPath, "utf-8"),
      });
    }
  }

  return collected.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

async function runAccuracyEvaluation(): Promise<AccuracyReport> {
  if (!fs.existsSync(TEST_CSV_PATH)) {
    throw new Error("Hand-labelled test dataset not found.");
  }
  const csvContent = fs.readFileSync(TEST_CSV_PATH, "utf-8");
  const parsed = Papa.parse<Record<string, string>>(csvContent, {
    header: true,
    skipEmptyLines: true,
  });

  const rows = parsed.data;
  const total = rows.length;
  if (total === 0) {
    throw new Error("Test dataset is empty.");
  }

  const correctCounts = {
    category: 0,
    priority: 0,
    sentiment: 0,
    assigned_team: 0,
  };
  let failedPredictions = 0;

  const bulkModel = "gemini-3.5-flash-lite";
  const results: AccuracyRowResult[] = new Array(total);

  for (let idx = 0; idx < total; idx++) {
    const row = rows[idx];
    const ticketText = (row.ticket_text || "").trim();
    const expected = {
      category: (row.expected_category || "").trim(),
      priority: (row.expected_priority || "").trim(),
      sentiment: (row.expected_sentiment || "").trim(),
      assigned_team: (row.expected_assigned_team || "").trim(),
    };

    try {
      const { result, attempts } = await classifyTicketWithRetry(
        ticketText,
        3,
        bulkModel
      );
      const predicted = {
        category: result.category,
        priority: result.priority,
        sentiment: result.sentiment,
        assigned_team: result.assigned_team,
      };
      const matches = {
        category: predicted.category === expected.category,
        priority: predicted.priority === expected.priority,
        sentiment: predicted.sentiment === expected.sentiment,
        assigned_team: predicted.assigned_team === expected.assigned_team,
      };

      if (matches.category) correctCounts.category += 1;
      if (matches.priority) correctCounts.priority += 1;
      if (matches.sentiment) correctCounts.sentiment += 1;
      if (matches.assigned_team) correctCounts.assigned_team += 1;

      results[idx] = {
        index: idx + 1,
        ticket_text: ticketText,
        expected,
        predicted,
        matches,
        attempts,
        status: "ok",
      };
    } catch (err) {
      failedPredictions += 1;
      results[idx] = {
        index: idx + 1,
        ticket_text: ticketText,
        expected,
        status: "error",
        error: err instanceof Error ? err.message : "Evaluation error",
      };
    }

    if (idx < total - 1) {
      await new Promise((resolve) => setTimeout(resolve, 4200));
    }
  }

  const accuracyPercent = {
    category: Number(((correctCounts.category / total) * 100).toFixed(2)),
    priority: Number(((correctCounts.priority / total) * 100).toFixed(2)),
    sentiment: Number(((correctCounts.sentiment / total) * 100).toFixed(2)),
    assigned_team: Number(
      ((correctCounts.assigned_team / total) * 100).toFixed(2)
    ),
  };

  const overallAverage = Number(
    (
      (accuracyPercent.category +
        accuracyPercent.priority +
        accuracyPercent.sentiment +
        accuracyPercent.assigned_team) /
      4
    ).toFixed(2)
  );

  const report: AccuracyReport = {
    measured_at: new Date().toISOString(),
    model: bulkModel,
    total_tickets: total,
    failed_predictions: failedPredictions,
    correct_counts: correctCounts,
    accuracy_percent: accuracyPercent,
    overall_average_accuracy_percent: overallAverage,
    results,
  };

  fs.writeFileSync(REPORT_CACHE_PATH, JSON.stringify(report, null, 2), "utf-8");
  return report;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "3mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", model: GEMINI_MODEL });
  });

  app.get("/api/tickets", (req, res) => {
    const category = String(req.query.category || "").trim();
    const priority = String(req.query.priority || "").trim();
    const sentiment = String(req.query.sentiment || "").trim();
    const search = String(req.query.search || "").trim();

    let query = "SELECT * FROM tickets WHERE 1=1";
    const params: string[] = [];

    if (category && category !== "All") {
      query += " AND category = ?";
      params.push(category);
    }
    if (priority && priority !== "All") {
      query += " AND priority = ?";
      params.push(priority);
    }
    if (sentiment && sentiment !== "All") {
      query += " AND sentiment = ?";
      params.push(sentiment);
    }
    if (search) {
      query +=
        " AND (ticket_text LIKE ? OR ticket_id LIKE ? OR assigned_team LIKE ?)";
      const likeTerm = `%${search}%`;
      params.push(likeTerm, likeTerm, likeTerm);
    }

    query += " ORDER BY id DESC";
    const rows = db.prepare(query).all(...params);
    res.json({ tickets: rows, count: rows.length });
  });

  app.post("/api/tickets", async (req, res) => {
    const parsedInput = TicketInputSchema.safeParse(req.body);
    if (!parsedInput.success) {
      res.status(400).json({
        error:
          parsedInput.error.issues[0]?.message || "Invalid customer ticket input.",
      });
      return;
    }

    try {
      const { result, attempts } = await classifyTicketWithRetry(
        parsedInput.data.ticket_text
      );
      const saved = insertTicket(parsedInput.data.ticket_text, result, "single");
      res.status(201).json({ ticket: saved, attempts });
    } catch (error) {
      res.status(502).json({
        error:
          error instanceof Error ? error.message : "AI classification failed.",
      });
    }
  });

  app.post("/api/tickets/csv", async (req, res) => {
    const filename = String(req.body?.filename || "").trim();
    const csvContent = String(req.body?.csvContent || "");

    if (!filename.toLowerCase().endsWith(".csv")) {
      res.status(400).json({ error: "Only .csv files are permitted." });
      return;
    }

    if (Buffer.byteLength(csvContent, "utf-8") > MAX_CSV_BYTES) {
      res.status(413).json({
        error: "Uploaded CSV exceeds the 2 MB maximum size limit.",
      });
      return;
    }

    if (!csvContent.trim()) {
      res.status(400).json({ error: "Uploaded CSV file is empty." });
      return;
    }

    const parsedCsv = Papa.parse<Record<string, string>>(csvContent, {
      header: true,
      skipEmptyLines: true,
    });

    if (parsedCsv.errors.length > 0 && parsedCsv.data.length === 0) {
      res.status(400).json({
        error: `Unable to parse CSV: ${parsedCsv.errors[0].message}`,
      });
      return;
    }

    const rows = parsedCsv.data;
    if (rows.length === 0) {
      res.status(400).json({ error: "Uploaded CSV file contains no rows." });
      return;
    }
    if (rows.length > MAX_CSV_ROWS) {
      res.status(400).json({
        error: `CSV contains ${rows.length} rows. Maximum allowed per upload is ${MAX_CSV_ROWS}.`,
      });
      return;
    }

    const headers = Object.keys(rows[0] || {});
    const candidateKeys = [
      "ticket_text",
      "complaint",
      "message",
      "description",
      "ticket",
      "text",
    ];
    const matchedCol = headers.find((header) =>
      candidateKeys.includes(header.trim().toLowerCase())
    );

    if (!matchedCol) {
      res.status(400).json({
        error:
          "CSV must contain a 'ticket_text' (or 'complaint' / 'message') column.",
      });
      return;
    }

    const processed: ReturnType<typeof insertTicket>[] = [];
    const errors: { row: number; error: string }[] = [];

    for (let i = 0; i < rows.length; i += 2) {
      const slice = rows.slice(i, i + 2);
      await Promise.all(
        slice.map(async (row, offset) => {
          const rowNum = i + offset + 2;
          const rawText = String(row[matchedCol] || "");
          const validatedInput = TicketInputSchema.safeParse({
            ticket_text: rawText,
          });
          if (!validatedInput.success) {
            errors.push({
              row: rowNum,
              error:
                validatedInput.error.issues[0]?.message ||
                "Invalid ticket text",
            });
            return;
          }
          try {
            const { result } = await classifyTicketWithRetry(
              validatedInput.data.ticket_text,
              3,
              "gemini-3.5-flash-lite"
            );
            const saved = insertTicket(
              validatedInput.data.ticket_text,
              result,
              "csv"
            );
            processed.push(saved);
          } catch (err) {
            errors.push({
              row: rowNum,
              error:
                err instanceof Error ? err.message : "Classification failed",
            });
          }
        })
      );
    }

    res.status(processed.length > 0 ? 200 : 400).json({
      processed_count: processed.length,
      failed_count: errors.length,
      tickets: processed,
      errors,
    });
  });

  app.post("/api/tickets/sample", async (req, res) => {
    const count = Math.min(Math.max(Number(req.body?.count || 8), 1), 36);
    if (!fs.existsSync(SAMPLE_CSV_PATH)) {
      res.status(404).json({ error: "Sample CSV dataset not found." });
      return;
    }

    const csvText = fs.readFileSync(SAMPLE_CSV_PATH, "utf-8");
    const parsed = Papa.parse<Record<string, string>>(csvText, {
      header: true,
      skipEmptyLines: true,
    });
    const sampleRows = parsed.data.slice(0, count);

    const processed: ReturnType<typeof insertTicket>[] = [];
    const errors: { row: number; error: string }[] = [];

    for (let i = 0; i < sampleRows.length; i += 2) {
      const slice = sampleRows.slice(i, i + 2);
      await Promise.all(
        slice.map(async (row, offset) => {
          const text = (row.ticket_text || "").trim();
          if (!text) return;
          try {
            const { result } = await classifyTicketWithRetry(
              text,
              3,
              "gemini-3.5-flash-lite"
            );
            processed.push(insertTicket(text, result, "sample"));
          } catch (err) {
            errors.push({
              row: i + offset + 2,
              error:
                err instanceof Error ? err.message : "Classification failed",
            });
          }
        })
      );
    }

    res.status(processed.length > 0 ? 200 : 502).json({
      processed_count: processed.length,
      failed_count: errors.length,
      tickets: processed,
      errors,
    });
  });

  app.delete("/api/tickets/:ticketId", (req, res) => {
    const ticketId = String(req.params.ticketId || "").trim();
    const info = db
      .prepare("DELETE FROM tickets WHERE ticket_id = ?")
      .run(ticketId);
    res.json({ deleted: Number(info.changes) > 0 });
  });

  app.post("/api/tickets/clear", (_req, res) => {
    db.exec("DELETE FROM tickets");
    res.json({ cleared: true });
  });

  app.get("/api/stats", (_req, res) => {
    const totalRow = db
      .prepare("SELECT COUNT(*) AS count FROM tickets")
      .get() as { count: number };
    const p1Row = db
      .prepare("SELECT COUNT(*) AS count FROM tickets WHERE priority = 'P1'")
      .get() as { count: number };
    const urgentRow = db
      .prepare(
        "SELECT COUNT(*) AS count FROM tickets WHERE priority IN ('P1', 'P2')"
      )
      .get() as { count: number };
    const negRow = db
      .prepare(
        "SELECT COUNT(*) AS count FROM tickets WHERE sentiment IN ('Frustrated', 'Angry')"
      )
      .get() as { count: number };

    const catRows = db
      .prepare(
        "SELECT category, COUNT(*) AS count FROM tickets GROUP BY category ORDER BY count DESC"
      )
      .all() as { category: string; count: number }[];
    const priRows = db
      .prepare(
        "SELECT priority, COUNT(*) AS count FROM tickets GROUP BY priority ORDER BY priority ASC"
      )
      .all() as { priority: string; count: number }[];
    const sentRows = db
      .prepare(
        "SELECT sentiment, COUNT(*) AS count FROM tickets GROUP BY sentiment ORDER BY count DESC"
      )
      .all() as { sentiment: string; count: number }[];
    const teamRows = db
      .prepare(
        "SELECT assigned_team, COUNT(*) AS count FROM tickets GROUP BY assigned_team ORDER BY count DESC"
      )
      .all() as { assigned_team: string; count: number }[];

    const toRecord = (rows: Record<string, unknown>[], key: string) => {
      const out: Record<string, number> = {};
      for (const r of rows) {
        out[String(r[key])] = Number(r.count);
      }
      return out;
    };

    res.json({
      total_tickets: Number(totalRow.count),
      p1_count: Number(p1Row.count),
      urgent_count: Number(urgentRow.count),
      negative_sentiment_count: Number(negRow.count),
      by_category: toRecord(catRows, "category"),
      by_priority: toRecord(priRows, "priority"),
      by_sentiment: toRecord(sentRows, "sentiment"),
      by_team: toRecord(teamRows, "assigned_team"),
    });
  });

  app.get("/api/evaluate/latest", (_req, res) => {
    if (!fs.existsSync(REPORT_CACHE_PATH)) {
      res.json({ report: null });
      return;
    }
    try {
      const raw = fs.readFileSync(REPORT_CACHE_PATH, "utf-8");
      res.json({ report: JSON.parse(raw) });
    } catch {
      res.json({ report: null });
    }
  });

  app.post("/api/evaluate", async (_req, res) => {
    try {
      const report = await runAccuracyEvaluation();
      res.json({ report });
    } catch (error) {
      res.status(502).json({
        error:
          error instanceof Error ? error.message : "Accuracy evaluation failed.",
      });
    }
  });

  app.get("/api/sample-csv", (_req, res) => {
    if (!fs.existsSync(SAMPLE_CSV_PATH)) {
      res.status(404).send("Sample CSV not found.");
      return;
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="sample_tickets.csv"'
    );
    res.send(fs.readFileSync(SAMPLE_CSV_PATH, "utf-8"));
  });

  app.get("/api/flask-project/files", (_req, res) => {
    if (!fs.existsSync(FLASK_DIR)) {
      res.status(404).json({ error: "Flask project directory not found." });
      return;
    }
    const files = collectFlaskProjectFiles(FLASK_DIR);
    res.json({ files });
  });

  app.get("/api/flask-project/download", async (_req, res) => {
    if (!fs.existsSync(FLASK_DIR)) {
      res.status(404).json({ error: "Flask project directory not found." });
      return;
    }
    const zip = new JSZip();
    const rootFolder = zip.folder("CustomerSupportTicketTriage");
    const files = collectFlaskProjectFiles(FLASK_DIR);
    for (const file of files) {
      rootFolder?.file(file.relativePath, file.content);
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="CustomerSupportTicketTriage.zip"'
    );
    res.send(buffer);
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(ROOT_DIR, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`TriageDesk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
