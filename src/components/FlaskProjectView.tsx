import { useEffect, useState } from "react";
import { Download, FileCode2 } from "lucide-react";

interface FlaskFile {
  relativePath: string;
  content: string;
}

const VIVA_QA = [
  {
    q: "Why did you use Pydantic alongside Gemini's JSON response mode?",
    a: "LLMs are probabilistic and can occasionally return missing keys, unexpected enum strings, or malformed JSON. Pydantic acts as a deterministic contract layer that validates types, literal enums, and string length constraints before anything touches the SQLite database.",
  },
  {
    q: "Why choose SQLite over PostgreSQL or in-memory Python lists?",
    a: "SQLite is serverless, built into Python's standard library, stores persistent records in a single file (database/tickets.db), and prevents data loss on server restarts without requiring external database infrastructure during local demonstrations.",
  },
  {
    q: "How do you prevent SQL injection and CSV upload abuse in Flask?",
    a: "All SQLite queries use parameterized '?' placeholders rather than string interpolation. For CSV uploads, Flask enforces MAX_CONTENT_LENGTH (2 MB), checks the .csv extension, limits batch size to 60 rows, and validates every row through Pydantic's TicketInput model.",
  },
  {
    q: "What happens if Gemini returns malformed JSON or experiences a transient network error?",
    a: "classify_ticket() wraps JSON parsing and Pydantic validation inside a bounded retry loop (max 3 attempts with linear backoff). If validation fails after 3 retries, it raises TicketClassificationError so the endpoint returns HTTP 502 with a clear error message instead of crashing or saving corrupt data.",
  },
];

export function FlaskProjectView() {
  const [files, setFiles] = useState<FlaskFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("app.py");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/flask-project/files")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        const list: FlaskFile[] = data.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.relativePath === "app.py")) {
          setSelectedPath(list[0].relativePath);
        }
      })
      .catch(() => {
        if (active) setError("Could not load Python Flask source files.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentFile = files.find((f) => f.relativePath === selectedPath);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Python Flask Source Bundle &amp; Skill Lab Guide
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Complete Flask + Pydantic + SQLite + Pandas + Chart.js codebase ready to run on Windows 11, push to GitHub, and deploy to Render.
          </p>
        </div>
        <a
          href="/api/flask-project/download"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Download Flask ZIP
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Windows 11 Quick Start
          </h3>
          <pre className="text-xs bg-slate-950 text-slate-100 rounded-lg p-4 overflow-x-auto leading-relaxed">
{`cd CustomerSupportTicketTriage
python -m venv venv
venv\\Scripts\\activate
pip install -r requirements.txt
copy .env.example .env
# Add your GEMINI_API_KEY inside .env
python app.py
# Open http://127.0.0.1:5000
# Run accuracy benchmark:
python tests\\test_accuracy.py`}
          </pre>
        </div>

        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Key Viva Questions &amp; Answers
          </h3>
          <div className="space-y-4">
            {VIVA_QA.map((item) => (
              <div key={item.q} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                <p className="text-sm font-semibold text-slate-900">{item.q}</p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {item.a}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCode2 className="w-4 h-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              CustomerSupportTicketTriage/ Explorer
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-mono">
            {files.length} files
          </span>
        </div>

        {loading && (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading Flask codebase...
          </div>
        )}
        {error && (
          <div className="p-6 text-sm text-red-700 bg-red-50">{error}</div>
        )}
        {!loading && !error && (
          <div className="grid grid-cols-1 md:grid-cols-4 min-h-[420px]">
            <div className="border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50 p-2 space-y-1 max-h-[520px] overflow-y-auto">
              {files.map((file) => (
                <button
                  key={file.relativePath}
                  type="button"
                  onClick={() => setSelectedPath(file.relativePath)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono truncate cursor-pointer transition-colors ${
                    selectedPath === file.relativePath
                      ? "bg-blue-700 text-white"
                      : "text-slate-700 hover:bg-slate-200/70"
                  }`}
                >
                  {file.relativePath}
                </button>
              ))}
            </div>
            <div className="md:col-span-3 bg-slate-950 text-slate-100 p-4 overflow-auto max-h-[520px]">
              <div className="text-xs font-mono text-slate-400 mb-3 pb-2 border-b border-slate-800">
                {currentFile?.relativePath}
              </div>
              <pre className="text-xs font-mono leading-relaxed whitespace-pre">
                {currentFile?.content}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
