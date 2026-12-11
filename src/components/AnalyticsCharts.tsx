import { useEffect, useRef } from "react";
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import type { DashboardStats } from "../lib/triageSchema";

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  DoughnutController,
  ArcElement,
  Tooltip,
  Legend
);

interface AnalyticsChartsProps {
  stats: DashboardStats;
}

export function AnalyticsCharts({ stats }: AnalyticsChartsProps) {
  const categoryRef = useRef<HTMLCanvasElement | null>(null);
  const priorityRef = useRef<HTMLCanvasElement | null>(null);
  const sentimentRef = useRef<HTMLCanvasElement | null>(null);
  const teamRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const instances: Chart[] = [];

    if (categoryRef.current) {
      const labels = Object.keys(stats.by_category);
      const values = Object.values(stats.by_category);
      instances.push(
        new Chart(categoryRef.current, {
          type: "bar",
          data: {
            labels: labels.length ? labels : ["No Data"],
            datasets: [
              {
                label: "Tickets",
                data: values.length ? values : [0],
                backgroundColor: "#1d4ed8",
                borderRadius: 6,
                maxBarThickness: 42,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              y: { beginAtZero: true, ticks: { precision: 0 } },
              x: { grid: { display: false } },
            },
          },
        })
      );
    }

    if (priorityRef.current) {
      const priorityOrder = ["P1", "P2", "P3", "P4"];
      const counts = priorityOrder.map((p) => stats.by_priority[p] || 0);
      instances.push(
        new Chart(priorityRef.current, {
          type: "doughnut",
          data: {
            labels: [
              "P1 Critical",
              "P2 High",
              "P3 Medium",
              "P4 Low",
            ],
            datasets: [
              {
                data: counts,
                backgroundColor: ["#dc2626", "#d97706", "#1d4ed8", "#64748b"],
                borderWidth: 2,
                borderColor: "#ffffff",
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "62%",
            plugins: {
              legend: {
                position: "bottom",
                labels: { boxWidth: 12, padding: 14 },
              },
            },
          },
        })
      );
    }

    if (sentimentRef.current) {
      const order = ["Positive", "Neutral", "Frustrated", "Angry"];
      const counts = order.map((s) => stats.by_sentiment[s] || 0);
      instances.push(
        new Chart(sentimentRef.current, {
          type: "bar",
          data: {
            labels: order,
            datasets: [
              {
                label: "Tickets",
                data: counts,
                backgroundColor: ["#16a34a", "#64748b", "#d97706", "#dc2626"],
                borderRadius: 6,
                maxBarThickness: 48,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              y: { beginAtZero: true, ticks: { precision: 0 } },
              x: { grid: { display: false } },
            },
          },
        })
      );
    }

    if (teamRef.current) {
      const labels = Object.keys(stats.by_team);
      const values = Object.values(stats.by_team);
      instances.push(
        new Chart(teamRef.current, {
          type: "bar",
          data: {
            labels: labels.length ? labels : ["No Data"],
            datasets: [
              {
                label: "Assigned Tickets",
                data: values.length ? values : [0],
                backgroundColor: "#0f172a",
                borderRadius: 6,
                maxBarThickness: 32,
              },
            ],
          },
          options: {
            indexAxis: "y",
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { beginAtZero: true, ticks: { precision: 0 } },
              y: { grid: { display: false } },
            },
          },
        })
      );
    }

    return () => {
      instances.forEach((chart) => chart.destroy());
    };
  }, [stats]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">
          Tickets by Category
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Distribution across the 8 predefined support domains
        </p>
        <div className="relative h-64">
          <canvas ref={categoryRef} />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">
          Priority Breakdown
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Urgency levels from P1 Critical to P4 Low
        </p>
        <div className="relative h-64">
          <canvas ref={priorityRef} />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">
          Customer Sentiment
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Emotional tone detected across processed complaints
        </p>
        <div className="relative h-64">
          <canvas ref={sentimentRef} />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">
          Team Routing Volume
        </h3>
        <p className="text-xs text-slate-500 mb-4">
          Automated ticket allocation per specialist queue
        </p>
        <div className="relative h-64">
          <canvas ref={teamRef} />
        </div>
      </div>
    </div>
  );
}
