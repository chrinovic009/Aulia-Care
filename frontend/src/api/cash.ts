import { apiFetch } from "../config/api";
import { appLocale } from "../i18n";

export type Money = { CDF: number; USD: number };
export type Rate = { usdToCdf: number; day: string; isToday: boolean } | null;
export type CashSession = {
  id: string; status: "OPEN" | "CLOSED" | "HANDED_OVER"; cashierId: string; cashier?: string; openedAt: string; closedAt: string | null; handedAt: string | null;
  opening: Money; expected: Money; counted: Money | null; variance: Money | null; paymentsCount: number; closingNote: string | null;
};
export type Deposit = {
  id: string; patientId: string; patient?: { id: string; firstName: string; lastName: string }; amountCdf: string | number; currency: "CDF" | "USD"; paidAmount: string | number;
  method: string; status: "HELD" | "USED" | "REFUNDED"; usedCdf: string | number; remainingCdf: number; receivedAt: string; note: string | null;
};
export type Receivables = { total: number; buckets: Record<"0-30" | "31-60" | "61-90" | "90+", number>; patients: Array<{ patientId: string; name: string; phone: string | null; total: number; oldest: string; invoices: number }> };

const post = <T,>(path: string, body: unknown = {}) => apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) });

export const cashApi = {
  rate: () => apiFetch<Rate>("/cash/rate"),
  setRate: (usdToCdf: number) => post<Rate>("/cash/rate", { usdToCdf }),
  mySession: () => apiFetch<{ session: CashSession | null; rate: Rate }>("/cash/session"),
  open: (openingCdf: number, openingUsd: number) => post<CashSession>("/cash/session/open", { openingCdf, openingUsd }),
  close: (id: string, countedCdf: number, countedUsd: number, note?: string) => post<CashSession>(`/cash/session/${id}/close`, { countedCdf, countedUsd, note }),
  handOver: (id: string) => post<CashSession>(`/cash/session/${id}/hand-over`),
  sessions: (days = 14) => apiFetch<CashSession[]>(`/cash/sessions?days=${days}`),
  deposits: (patientId?: string) => apiFetch<Deposit[]>(`/cash/deposits${patientId ? `?patientId=${encodeURIComponent(patientId)}` : ""}`),
  receiveDeposit: (body: { patientId: string; currency: "CDF" | "USD"; paidAmount: number; method: string; note?: string }) => post<Deposit>("/cash/deposits", body),
  applyDeposit: (id: string, invoiceId: string) => post<Deposit>(`/cash/deposits/${id}/apply`, { invoiceId }),
  refundDeposit: (id: string) => post<Deposit>(`/cash/deposits/${id}/refund`),
  receivables: () => apiFetch<Receivables>("/cash/receivables"),
};

export const money = (value: number, currency: "CDF" | "USD" = "CDF") => `${value.toLocaleString(appLocale(), { minimumFractionDigits: currency === "USD" ? 2 : 0, maximumFractionDigits: 2 })} ${currency === "USD" ? "$" : "FC"}`;
