import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  Inbox,
  RefreshCw,
  Search,
  Send,
  Target,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AccuracyView } from "./components/AccuracyView";
import { AnalyticsCharts } from "./components/AnalyticsCharts";
import { FlaskProjectView } from "./components/FlaskProjectView";
import {
  ALLOWED_CATEGORIES,
  ALLOWED_PRIORITIES,
  ALLOWED_SENTIMENTS,
  type AccuracyReport,
  type DashboardStats,
  type TicketRecord,
} from "./lib/triageSchema";

type NavSection = "triage" | "analytics" | "accuracy" | "flask";

const EMPTY_STATS: DashboardStats = {
  total_tickets: 0,
  p1_count: 0,
  urgent_count: 0,
  negative_sentiment_count: 0,
  by_category: {},
  by_priority: {},
  by_sentiment: {},
  by_team: {},
};

const PRIORITY_LABELS: Record<string, string> = {
  P1: "P1 · Critical",
  P2: "P2 · High",
  P3: "P3 · Medium",
  P4: "P4 · Low",
};

const PRIORITY_TEXT_CLASS: Record<string, string> = {
  P1: "text-red-700 font-semibold",
  P2: "text-amber-700 font-semibold",
  P3: "text-blue-700 font-medium",
  P4: "text-slate-600 font-medium",
};

const SENTIMENT_TEXT_CLASS: Record<string, string> = {
  Angry: "text-red-700 font-medium",
  Frustrated: "text-amber-700 font-medium",
  Neutral: "text-slate-700",
  Positive: "text-emerald-700 font-medium",
};

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>("triage");
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [loadingQueue, setLoadingQueue] = useState<boolean>(true);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [priorityFilter, setPriorityFilter] = useState<string>("All");
  const [sentimentFilter, setSentimentFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Single ticket form
  const [ticketInput, setTicketInput] = useState<string>("");
  const [submittingSingle, setSubmittingSingle] = useState<boolean>(false);

  // CSV upload
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [uploadingCsv, setUploadingCsv] = useState<boolean>(false);
  const [loadingSample, setLoadingSample] = useState<boolean>(false);

  // Feedback banner
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Reply inspector modal/drawer
  const [selectedTicket, setSelectedTicket] = useState<TicketRecord | null>(
    null
  );
  const [copiedReply, setCopiedReply] = useState<boolean>(false);

  // Accuracy benchmark state
  const [accuracyReport, setAccuracyReport] = useState<AccuracyReport | null>(
    null
  );
  const [runningBenchmark, setRunningBenchmark] = useState<boolean>(false);
  const [benchmarkError, setBenchmarkError] = useState<string | null>(null);

  const loadTicketsAndStats = useCallback(async () => {
    setLoadingQueue(true);
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== "All") params.set("category", categoryFilter);
      if (priorityFilter !== "All") params.set("priority", priorityFilter);
      if (sentimentFilter !== "All") params.set("sentiment", sentimentFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());

      const [ticketsRes, statsRes] = await Promise.all([
        fetch(`/api/tickets?${params.toString()}`),
        fetch("/api/stats"),
      ]);
      const ticketsJson = await ticketsRes.json();
      const statsJson = await statsRes.json();

      if (!ticketsRes.ok) {
        throw new Error(ticketsJson.error || "Failed to load tickets.");
      }
      if (!statsRes.ok) {
        throw new Error(statsJson.error || "Failed to load analytics.");
      }

      setTickets(ticketsJson.tickets || []);
      setStats(statsJson);
    } catch (err) {
      setBanner({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to load workspace data.",
      });
    } finally {
      setLoadingQueue(false);
    }
  }, [categoryFilter, priorityFilter, sentimentFilter, searchQuery]);

  useEffect(() => {
    loadTicketsAndStats();
  }, [loadTicketsAndStats]);

  useEffect(() => {
    fetch("/api/evaluate/latest")
      .then((res) => res.json())
      .then((data) => {
        if (data.report) setAccuracyReport(data.report);
      })
      .catch(() => {
        // Silent initial check when no cached report exists
      });
  }, []);

  async function handleSingleSubmit(e: FormEvent) {
    e.preventDefault();
    setBanner(null);

    const trimmed = ticketInput.trim();
    if (trimmed.length < 10) {
      setBanner({
        type: "error",
        message: "Please enter at least 10 characters describing the customer ticket.",
      });
      return;
    }

    setSubmittingSingle(true);
    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket_text: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Ticket classification failed.");
      }

      setTicketInput("");
      setSelectedTicket(data.ticket);
      setBanner({
        type: "success",
        message: `Classified ${data.ticket.ticket_id} as ${data.ticket.category} (${data.ticket.priority}) and routed to ${data.ticket.assigned_team}.`,
      });
      await loadTicketsAndStats();
    } catch (err) {
      setBanner({
        type: "error",
        message: err instanceof Error ? err.message : "Classification failed.",
      });
    } finally {
      setSubmittingSingle(false);
    }
  }

  async function handleCsvUpload(e: FormEvent) {
    e.preventDefault();
    setBanner(null);

    if (!csvFile) {
      setBanner({
        type: "error",
        message: "Select a .csv file containing a ticket_text column first.",
      });
      return;
    }

    if (!csvFile.name.toLowerCase().endsWith(".csv")) {
      setBanner({
        type: "error",
        message: "Only .csv files are permitted.",
      });
      return;
    }

    if (csvFile.size > 2 * 1024 * 1024) {
      setBanner({
        type: "error",
        message: "Uploaded CSV exceeds the 2 MB size limit.",
      });
      return;
    }

    setUploadingCsv(true);
    try {
      const csvContent = await csvFile.text();
      const res = await fetch("/api/tickets/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: csvFile.name, csvContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "CSV batch upload failed.");
      }

      setCsvFile(null);
      setBanner({
        type: "success",
        message: `Processed ${data.processed_count} CSV tickets (${data.failed_count} failed).`,
      });
      await loadTicketsAndStats();
    } catch (err) {
      setBanner({
        type: "error",
        message: err instanceof Error ? err.message : "CSV upload failed.",
      });
    } finally {
      setUploadingCsv(false);
    }
  }

  async function handleLoadSampleBatch() {
    setBanner(null);
    setLoadingSample(true);
    try {
      const res = await fetch("/api/tickets/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count: 8 }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to classify sample batch.");
      }
      setBanner({
        type: "success",
        message: `Loaded and classified ${data.processed_count} realistic sample tickets into SQLite.`,
      });
      await loadTicketsAndStats();
    } catch (err) {
      setBanner({
        type: "error",
        message:
          err instanceof Error ? err.message : "Sample batch loading failed.",
      });
    } finally {
      setLoadingSample(false);
    }
  }

  async function handleClearQueue() {
    setBanner(null);
    try {
      await fetch("/api/tickets/clear", { method: "POST" });
      setSelectedTicket(null);
      setBanner({
        type: "success",
        message: "Cleared all tickets from the local SQLite database.",
      });
      await loadTicketsAndStats();
    } catch {
      setBanner({
        type: "error",
        message: "Could not clear ticket queue.",
      });
    }
  }

  async function handleRunAccuracy() {
    setRunningBenchmark(true);
    setBenchmarkError(null);
    try {
      const res = await fetch("/api/evaluate", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Benchmark failed.");
      }
      setAccuracyReport(data.report);
    } catch (err) {
      setBenchmarkError(
        err instanceof Error ? err.message : "Benchmark execution failed."
      );
    } finally {
      setRunningBenchmark(false);
    }
  }

  function handleCopyReply(text: string) {
    navigator.clipboard.writeText(text);
    setCopiedReply(true);
    setTimeout(() => setCopiedReply(false), 1800);
  }

  const navItems: { id: NavSection; label: string; icon: typeof Inbox }[] = [
    { id: "triage", label: "Ticket Triage", icon: Inbox },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "accuracy", label: "Accuracy Benchmark", icon: Target },
    { id: "flask", label: "Flask Code & Lab", icon: Code2 },
  ];

  const breadcrumbLabel: Record<NavSection, string> = {
    triage: "Support Operations / Ticket Triage",
    analytics: "Support Operations / Analytics Dashboard",
    accuracy: "Support Operations / Accuracy Benchmark",
    flask: "Support Operations / Flask Source & Lab Guide",
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-slate-950 text-slate-100 shrink-0 flex flex-col justify-between p-5">
        <div>
          <div className="pb-5 border-b border-slate-800">
            <span className="text-lg font-bold tracking-tight text-white block">
              TriageDesk
            </span>
            <span className="text-xs text-slate-400 block mt-0.5">
              AI Ticket Triage Console
            </span>
          </div>

          <nav className="mt-5 flex lg:flex-col gap-1.5 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveNav(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-blue-700 text-white"
                      : "text-slate-300 hover:bg-slate-900 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block pt-5 border-t border-slate-800 text-xs text-slate-400 space-y-1.5">
          <div className="flex items-center gap-2 text-slate-300 font-medium">
            <Database className="w-3.5 h-3.5" />
            <span>SQLite Storage Active</span>
          </div>
          <p className="leading-relaxed">
            Strict schema validation with automated retry and Chart.js reporting.
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
          <span className="text-sm font-medium text-slate-600 truncate">
            {breadcrumbLabel[activeNav]}
          </span>
          <a
            href="/api/flask-project/download"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Flask ZIP
          </a>
        </header>

        <main className="flex-1 p-6 max-w-[1320px] w-full mx-auto space-y-6">
          {banner && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-4 ${
                banner.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-red-50 border-red-200 text-red-900"
              }`}
            >
              <span>{banner.message}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-label="Dismiss message"
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <section
            aria-label="Ticket overview metrics"
            className="grid grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Total Tickets Processed
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {stats.total_tickets}
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                P1 Critical Queue
              </span>
              <span className="font-mono text-2xl font-semibold text-red-700 mt-1 block">
                {stats.p1_count}
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                High Urgency (P1 + P2)
              </span>
              <span className="font-mono text-2xl font-semibold text-amber-700 mt-1 block">
                {stats.urgent_count}
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Frustrated / Angry Customers
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {stats.negative_sentiment_count}
              </span>
            </div>
          </section>

          {activeNav === "triage" && (
            <>
              {/* Intake Grid */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Single Ticket Form */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
                  <h2 className="text-base font-semibold text-slate-900">
                    Single Ticket Triage
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 mb-4">
                    Paste a customer message to classify category, priority, sentiment, routing team, and drafted response.
                  </p>
                  <form onSubmit={handleSingleSubmit} className="space-y-3">
                    <div>
                      <label
                        htmlFor="ticket-textarea"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Customer Complaint
                      </label>
                      <textarea
                        id="ticket-textarea"
                        rows={4}
                        value={ticketInput}
                        onChange={(e) => setTicketInput(e.target.value)}
                        placeholder="Example: My UPI payment failed during checkout, yet ₹4,500 was debited from my bank account and no order confirmation appeared."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={submittingSingle}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {submittingSingle ? "Classifying..." : "Classify Ticket"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setTicketInput(
                            "Someone made an unauthorized $890 purchase on my fintech card from overseas and changed my recovery email. Freeze my account immediately!"
                          )
                        }
                        className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
                      >
                        Fill Sample Complaint
                      </button>
                    </div>
                  </form>
                </div>

                {/* CSV Upload & Sample Dataset */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Bulk CSV Upload
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 mb-4">
                      Upload a <code className="bg-slate-100 px-1 rounded">.csv</code>{" "}
                      file with a <code className="bg-slate-100 px-1 rounded">ticket_text</code>{" "}
                      column (max 2 MB, up to 60 rows).
                    </p>

                    <form onSubmit={handleCsvUpload} className="space-y-3">
                      <label className="block">
                        <span className="sr-only">Choose CSV file</span>
                        <input
                          type="file"
                          accept=".csv"
                          onChange={(e) =>
                            setCsvFile(e.target.files?.[0] || null)
                          }
                          className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100 cursor-pointer"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={uploadingCsv}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        {uploadingCsv
                          ? "Processing CSV Batch..."
                          : "Upload & Classify CSV"}
                      </button>
                    </form>
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleLoadSampleBatch}
                      disabled={loadingSample}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 disabled:opacity-60 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      {loadingSample
                        ? "Classifying 8 Sample Tickets..."
                        : "Classify 8 Sample Tickets"}
                    </button>

                    <a
                      href="/api/sample-csv"
                      className="text-xs text-slate-600 hover:text-slate-900 underline"
                    >
                      Download 36-Row Sample CSV
                    </a>
                  </div>
                </div>
              </section>

              {/* Ticket Queue Table */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-5 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Processed Ticket Queue
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      {tickets.length} ticket{tickets.length === 1 ? "" : "s"}{" "}
                      matching current filters
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search text or ID..."
                        aria-label="Search tickets"
                        className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 w-44"
                      />
                    </div>

                    <select
                      aria-label="Filter by category"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="All">All Categories</option>
                      {ALLOWED_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by priority"
                      value={priorityFilter}
                      onChange={(e) => setPriorityFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="All">All Priorities</option>
                      {ALLOWED_PRIORITIES.map((pri) => (
                        <option key={pri} value={pri}>
                          {PRIORITY_LABELS[pri]}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Filter by sentiment"
                      value={sentimentFilter}
                      onChange={(e) => setSentimentFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="All">All Sentiments</option>
                      {ALLOWED_SENTIMENTS.map((sent) => (
                        <option key={sent} value={sent}>
                          {sent}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={loadTicketsAndStats}
                      title="Refresh queue"
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>

                    {stats.total_tickets > 0 && (
                      <button
                        type="button"
                        onClick={handleClearQueue}
                        title="Clear all tickets"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-xs text-slate-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {loadingQueue ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    Loading tickets from SQLite...
                  </div>
                ) : tickets.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-medium text-slate-800">
                      No tickets in the queue yet.
                    </p>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      Submit a complaint above, upload a CSV file, or classify 8 sample tickets to see triage results.
                    </p>
                    <button
                      type="button"
                      onClick={handleLoadSampleBatch}
                      disabled={loadingSample}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      {loadingSample
                        ? "Classifying Sample Batch..."
                        : "Load & Classify 8 Sample Tickets"}
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                          <th className="py-3 px-4 font-semibold">Ticket ID</th>
                          <th className="py-3 px-4 font-semibold">Complaint</th>
                          <th className="py-3 px-4 font-semibold">Category</th>
                          <th className="py-3 px-4 font-semibold">Priority</th>
                          <th className="py-3 px-4 font-semibold">Sentiment</th>
                          <th className="py-3 px-4 font-semibold">Assigned Team</th>
                          <th className="py-3 px-4 font-semibold">Drafted Reply</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {tickets.map((t) => (
                          <tr
                            key={t.ticket_id}
                            onClick={() => setSelectedTicket(t)}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap align-top">
                              {t.ticket_id}
                            </td>
                            <td className="py-3 px-4 text-slate-800 max-w-xs align-top">
                              <p className="line-clamp-2 text-xs leading-relaxed">
                                {t.ticket_text}
                              </p>
                            </td>
                            <td className="py-3 px-4 text-xs font-medium text-slate-800 whitespace-nowrap align-top">
                              {t.category}
                            </td>
                            <td
                              className={`py-3 px-4 font-mono text-xs whitespace-nowrap align-top ${
                                PRIORITY_TEXT_CLASS[t.priority] || "text-slate-700"
                              }`}
                            >
                              {PRIORITY_LABELS[t.priority] || t.priority}
                            </td>
                            <td
                              className={`py-3 px-4 text-xs whitespace-nowrap align-top ${
                                SENTIMENT_TEXT_CLASS[t.sentiment] ||
                                "text-slate-700"
                              }`}
                            >
                              {t.sentiment}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap align-top">
                              {t.assigned_team}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 max-w-sm align-top">
                              <p className="line-clamp-2 leading-relaxed">
                                {t.drafted_reply}
                              </p>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {activeNav === "analytics" && (
            <section className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Ticket Volume &amp; Triage Analytics
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Real-time Chart.js visualizations powered by SQLite aggregations.
                  </p>
                </div>
                {stats.total_tickets === 0 && (
                  <button
                    type="button"
                    onClick={handleLoadSampleBatch}
                    disabled={loadingSample}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {loadingSample
                      ? "Classifying..."
                      : "Populate with 8 Sample Tickets"}
                  </button>
                )}
              </div>

              <AnalyticsCharts stats={stats} />
            </section>
          )}

          {activeNav === "accuracy" && (
            <AccuracyView
              report={accuracyReport}
              running={runningBenchmark}
              error={benchmarkError}
              onRunEvaluation={handleRunAccuracy}
            />
          )}

          {activeNav === "flask" && <FlaskProjectView />}
        </main>
      </div>

      {/* Drafted Reply Detail Drawer */}
      {selectedTicket && (
        <div
          className="fixed inset-0 bg-slate-950/40 z-50 flex justify-end"
          onClick={() => setSelectedTicket(null)}
        >
          <div
            className="w-full max-w-lg bg-white h-full border-l border-slate-200 p-6 overflow-y-auto flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <span className="font-mono text-xs text-slate-500 block">
                    {selectedTicket.ticket_id} ·{" "}
                    {new Date(selectedTicket.created_at).toLocaleString()}
                  </span>
                  <h3 className="text-lg font-semibold text-slate-900 mt-1">
                    {selectedTicket.category} —{" "}
                    {PRIORITY_LABELS[selectedTicket.priority] ||
                      selectedTicket.priority}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedTicket(null)}
                  aria-label="Close ticket details"
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm border-b border-slate-100 pb-4">
                <div>
                  <span className="text-xs text-slate-500 block">
                    Sentiment
                  </span>
                  <span
                    className={`mt-0.5 block ${
                      SENTIMENT_TEXT_CLASS[selectedTicket.sentiment] ||
                      "text-slate-900"
                    }`}
                  >
                    {selectedTicket.sentiment}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">
                    Assigned Team
                  </span>
                  <span className="text-slate-900 font-medium mt-0.5 block">
                    {selectedTicket.assigned_team}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-2">
                  Original Customer Complaint
                </h4>
                <p className="text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed">
                  {selectedTicket.ticket_text}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-semibold text-slate-500">
                    AI-Drafted First Reply
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyReply(selectedTicket.drafted_reply)
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                  >
                    {copiedReply ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Reply
                      </>
                    )}
                  </button>
                </div>
                <div className="text-sm text-slate-900 bg-white border border-slate-200 rounded-lg p-4 leading-relaxed">
                  {selectedTicket.drafted_reply}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
