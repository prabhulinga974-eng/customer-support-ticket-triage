let categoryChart = null;
let priorityChart = null;
let sentimentChart = null;

function showAlert(message, type = "success") {
  const banner = document.getElementById("alertBanner");
  banner.textContent = message;
  banner.className = `alert ${type}`;
}

function clearAlert() {
  const banner = document.getElementById("alertBanner");
  banner.className = "alert hidden";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

async function fetchTickets() {
  const category = document.getElementById("categoryFilter").value;
  const priority = document.getElementById("priorityFilter").value;
  const search = document.getElementById("searchInput").value.trim();

  const params = new URLSearchParams();
  if (category !== "All") params.set("category", category);
  if (priority !== "All") params.set("priority", priority);
  if (search) params.set("search", search);

  const res = await fetch(`/api/tickets?${params.toString()}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to load tickets.");
  }

  renderTicketsTable(data.tickets);
}

function renderTicketsTable(tickets) {
  const tbody = document.getElementById("ticketsTableBody");
  const countText = document.getElementById("ticketCountText");
  countText.textContent = `${tickets.length} ticket${tickets.length === 1 ? "" : "s"} displayed`;

  if (!tickets.length) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">No matching tickets found.</td></tr>';
    return;
  }

  tbody.innerHTML = tickets
    .map(
      (t) => `
      <tr>
        <td class="mono">${escapeHtml(t.ticket_id)}</td>
        <td>${escapeHtml(t.ticket_text)}</td>
        <td>${escapeHtml(t.category)}</td>
        <td class="priority-text priority-${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</td>
        <td>${escapeHtml(t.sentiment)}</td>
        <td>${escapeHtml(t.assigned_team)}</td>
        <td>${escapeHtml(t.drafted_reply)}</td>
      </tr>
    `
    )
    .join("");
}

async function fetchStats() {
  const res = await fetch("/api/stats");
  const stats = await res.json();
  if (!res.ok) {
    throw new Error(stats.error || "Failed to load statistics.");
  }

  document.getElementById("kpiTotal").textContent = stats.total_tickets;
  document.getElementById("kpiP1").textContent = stats.p1_count;
  document.getElementById("kpiUrgent").textContent = stats.urgent_count;
  document.getElementById("kpiNegative").textContent = stats.negative_sentiment_count;

  renderCharts(stats);
}

function renderCharts(stats) {
  const catCtx = document.getElementById("categoryChart");
  const priCtx = document.getElementById("priorityChart");
  const sentCtx = document.getElementById("sentimentChart");

  if (categoryChart) categoryChart.destroy();
  if (priorityChart) priorityChart.destroy();
  if (sentimentChart) sentimentChart.destroy();

  categoryChart = new Chart(catCtx, {
    type: "bar",
    data: {
      labels: Object.keys(stats.by_category),
      datasets: [
        {
          label: "Tickets",
          data: Object.values(stats.by_category),
          backgroundColor: "#1d4ed8",
          borderRadius: 6,
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
  });

  const priorityOrder = ["P1", "P2", "P3", "P4"];
  priorityChart = new Chart(priCtx, {
    type: "doughnut",
    data: {
      labels: priorityOrder,
      datasets: [
        {
          data: priorityOrder.map((p) => stats.by_priority[p] || 0),
          backgroundColor: ["#dc2626", "#d97706", "#1d4ed8", "#64748b"],
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  });

  sentimentChart = new Chart(sentCtx, {
    type: "bar",
    data: {
      labels: Object.keys(stats.by_sentiment),
      datasets: [
        {
          label: "Tickets",
          data: Object.values(stats.by_sentiment),
          backgroundColor: ["#16a34a", "#64748b", "#d97706", "#dc2626"],
          borderRadius: 6,
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
  });
}

async function refreshAll() {
  try {
    await Promise.all([fetchTickets(), fetchStats()]);
  } catch (err) {
    showAlert(err.message, "error");
  }
}

document.getElementById("singleTicketForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAlert();
  const textarea = document.getElementById("ticketText");
  const btn = document.getElementById("submitTicketBtn");
  const loader = document.getElementById("singleLoader");
  const text = textarea.value.trim();

  if (text.length < 10) {
    showAlert("Please enter at least 10 characters describing the ticket.", "error");
    return;
  }

  btn.disabled = true;
  loader.classList.remove("hidden");

  try {
    const res = await fetch("/api/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket_text: text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Classification failed.");

    textarea.value = "";
    showAlert(
      `Classified ${data.ticket.ticket_id} as ${data.ticket.category} (${data.ticket.priority}) -> ${data.ticket.assigned_team}.`,
      "success"
    );
    await refreshAll();
  } catch (err) {
    showAlert(err.message, "error");
  } finally {
    btn.disabled = false;
    loader.classList.add("hidden");
  }
});

document.getElementById("csvUploadForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAlert();
  const fileInput = document.getElementById("csvFile");
  const btn = document.getElementById("uploadCsvBtn");
  const loader = document.getElementById("csvLoader");

  if (!fileInput.files.length) {
    showAlert("Please select a .csv file first.", "error");
    return;
  }

  const formData = new FormData();
  formData.append("file", fileInput.files[0]);

  btn.disabled = true;
  loader.classList.remove("hidden");

  try {
    const res = await fetch("/api/tickets/csv", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "CSV processing failed.");

    fileInput.value = "";
    showAlert(
      `Processed ${data.processed_count} tickets from CSV (${data.failed_count} failed).`,
      "success"
    );
    await refreshAll();
  } catch (err) {
    showAlert(err.message, "error");
  } finally {
    btn.disabled = false;
    loader.classList.add("hidden");
  }
});

document.getElementById("categoryFilter").addEventListener("change", fetchTickets);
document.getElementById("priorityFilter").addEventListener("change", fetchTickets);
document.getElementById("searchInput").addEventListener("input", fetchTickets);
document.getElementById("refreshBtn").addEventListener("click", refreshAll);

refreshAll();
