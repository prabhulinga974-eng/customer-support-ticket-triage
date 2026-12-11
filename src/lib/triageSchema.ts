import { z } from "zod";

export const ALLOWED_CATEGORIES = [
  "Billing",
  "Refund",
  "Payment",
  "Delivery",
  "Product Issue",
  "Account",
  "Technical Support",
  "Other",
] as const;

export const ALLOWED_PRIORITIES = ["P1", "P2", "P3", "P4"] as const;

export const ALLOWED_SENTIMENTS = [
  "Positive",
  "Neutral",
  "Frustrated",
  "Angry",
] as const;

export const ALLOWED_TEAMS = [
  "Billing & Finance",
  "Logistics & Fulfillment",
  "Product Quality & Returns",
  "Account & Security",
  "Technical Engineering",
  "General Support",
] as const;

export type TicketCategory = (typeof ALLOWED_CATEGORIES)[number];
export type TicketPriority = (typeof ALLOWED_PRIORITIES)[number];
export type TicketSentiment = (typeof ALLOWED_SENTIMENTS)[number];
export type AssignedTeam = (typeof ALLOWED_TEAMS)[number];

export const TicketInputSchema = z.object({
  ticket_text: z
    .string()
    .transform((val) => val.trim().replace(/\s+/g, " "))
    .refine((val) => val.length >= 10, {
      message: "Ticket text must contain at least 10 meaningful characters.",
    })
    .refine((val) => val.length <= 4000, {
      message: "Ticket text cannot exceed 4,000 characters.",
    }),
});

export const AITriageResponseSchema = z.object({
  category: z.enum(ALLOWED_CATEGORIES),
  priority: z.enum(ALLOWED_PRIORITIES),
  sentiment: z.enum(ALLOWED_SENTIMENTS),
  assigned_team: z.enum(ALLOWED_TEAMS),
  drafted_reply: z
    .string()
    .transform((val) => val.trim())
    .refine((val) => val.length >= 20 && val.length <= 1500, {
      message: "Drafted reply must be between 20 and 1,500 characters.",
    }),
});

export type AITriageResponse = z.infer<typeof AITriageResponseSchema>;

export interface TicketRecord extends AITriageResponse {
  id: number;
  ticket_id: string;
  ticket_text: string;
  source: "single" | "csv" | "sample";
  created_at: string;
}

export interface DashboardStats {
  total_tickets: number;
  p1_count: number;
  urgent_count: number;
  negative_sentiment_count: number;
  by_category: Record<string, number>;
  by_priority: Record<string, number>;
  by_sentiment: Record<string, number>;
  by_team: Record<string, number>;
}

export interface AccuracyRowResult {
  index: number;
  ticket_text: string;
  expected: {
    category: string;
    priority: string;
    sentiment: string;
    assigned_team: string;
  };
  predicted?: {
    category: string;
    priority: string;
    sentiment: string;
    assigned_team: string;
  };
  matches?: {
    category: boolean;
    priority: boolean;
    sentiment: boolean;
    assigned_team: boolean;
  };
  attempts?: number;
  status: "ok" | "error";
  error?: string;
}

export interface AccuracyReport {
  measured_at: string;
  model: string;
  total_tickets: number;
  failed_predictions: number;
  correct_counts: {
    category: number;
    priority: number;
    sentiment: number;
    assigned_team: number;
  };
  accuracy_percent: {
    category: number;
    priority: number;
    sentiment: number;
    assigned_team: number;
  };
  overall_average_accuracy_percent: number;
  results: AccuracyRowResult[];
}
