import { CheckCircle2, Play, XCircle } from "lucide-react";
import type { AccuracyReport } from "../lib/triageSchema";

interface AccuracyViewProps {
  report: AccuracyReport | null;
  running: boolean;
  error: string | null;
  onRunEvaluation: () => void;
}

export function AccuracyView({
  report,
  running,
  error,
  onRunEvaluation,
}: AccuracyViewProps) {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            20-Ticket Hand-Labelled Accuracy Benchmark
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Evaluates live Gemini predictions against{" "}
            <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded">
              tests/test_tickets.csv
            </code>{" "}
            using the exact formula: (Correct Predictions / Total Predictions) × 100.
          </p>
        </div>
        <button
          type="button"
          onClick={onRunEvaluation}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-4 h-4" />
          {running ? "Running 20 Tickets..." : "Run Live Benchmark"}
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {running && (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-900">
            Classifying 20 hand-labelled tickets with strict schema validation...
          </p>
          <p className="text-xs text-slate-500 mt-1">
            This executes live requests against Gemini and compares all four fields per ticket.
          </p>
        </div>
      )}

      {!running && !report && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-800">
            No benchmark run recorded yet.
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Click &ldquo;Run Live Benchmark&rdquo; to measure actual Category, Priority, Sentiment, and Assigned Team accuracy.
          </p>
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Category Accuracy
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {report.accuracy_percent.category}%
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {report.correct_counts.category}/{report.total_tickets} correct
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Priority Accuracy
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {report.accuracy_percent.priority}%
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {report.correct_counts.priority}/{report.total_tickets} correct
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Sentiment Accuracy
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {report.accuracy_percent.sentiment}%
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {report.correct_counts.sentiment}/{report.total_tickets} correct
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Team Assignment
              </span>
              <span className="font-mono text-2xl font-semibold text-slate-900 mt-1 block">
                {report.accuracy_percent.assigned_team}%
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {report.correct_counts.assigned_team}/{report.total_tickets} correct
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500 block">
                Mean Field Accuracy
              </span>
              <span className="font-mono text-2xl font-semibold text-blue-700 mt-1 block">
                {report.overall_average_accuracy_percent}%
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {report.failed_predictions} API errors
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Per-Ticket Evaluation Breakdown
              </h3>
              <span className="text-xs text-slate-500 font-mono">
                Measured {new Date(report.measured_at).toLocaleString()} · Model:{" "}
                {report.model}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                    <th className="py-3 px-4 font-semibold">#</th>
                    <th className="py-3 px-4 font-semibold">Ticket Text</th>
                    <th className="py-3 px-4 font-semibold">Category</th>
                    <th className="py-3 px-4 font-semibold">Priority</th>
                    <th className="py-3 px-4 font-semibold">Sentiment</th>
                    <th className="py-3 px-4 font-semibold">Assigned Team</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.results.map((row) => (
                    <tr key={row.index} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 align-top">
                        {String(row.index).padStart(2, "0")}
                      </td>
                      <td className="py-3 px-4 text-slate-800 max-w-md align-top">
                        {row.ticket_text}
                      </td>
                      {(["category", "priority", "sentiment", "assigned_team"] as const).map(
                        (field) => {
                          const ok = row.matches?.[field];
                          const pred = row.predicted?.[field] ?? "Error";
                          const exp = row.expected[field];
                          return (
                            <td key={field} className="py-3 px-4 align-top">
                              <div className="flex items-start gap-1.5">
                                {ok ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                                )}
                                <div>
                                  <div
                                    className={`text-xs font-medium ${
                                      ok ? "text-slate-900" : "text-red-700"
                                    }`}
                                  >
                                    {pred}
                                  </div>
                                  {!ok && (
                                    <div className="text-[11px] text-slate-500">
                                      Expected: {exp}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                          );
                        }
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
