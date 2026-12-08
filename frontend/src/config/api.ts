import { isWriteBlocked, OFF_DUTY_MESSAGE } from "../components/staff/offDuty";
import { isBackgroundEndpoint } from "./backgroundEndpoints";
import { presentApiFailure, type FailureInput } from "./apiErrorPresentation";
/**
 * Centralized API configuration
 * All API endpoints and base URLs are defined here.
 */

export const API_CONFIG = {
  // Base URL for the API backend
  BASE_URL: import.meta.env.VITE_API_BASE_URL || "/api",

  // Authentication endpoints
  AUTH: {
    LOGIN: "/auth/login",
    REFRESH: "/auth/refresh",
    ME: "/auth/me",
    LOGOUT: "/auth/logout",
  },

  // Patient endpoints - PROTECTED (auth required)
  PATIENTS: {
    GET_ALL: "/patients",
    SEARCH: "/patients/search",
    GET_BY_ID: (id: string) => `/patients/${id}`,
    CREATE: "/patients",
    UPDATE: (id: string) => `/patients/${id}`,
    DELETE: (id: string) => `/patients/${id}`,
    CREATE_ADMISSION: "/patients/admissions",
  },

  // Nurse endpoints
  NURSE: {
    AWAITING_VITALS: "/patients/nurse/awaiting-vitals",
    ORIENTATION_HISTORY: "/patients/nurse/orientation-history",
    RECORD_VITAL_SIGNS: (patientId: string) =>
      `/patients/${patientId}/vital-signs`,
  },

  // Appointment endpoints
  APPOINTMENTS: {
    GET_ALL: "/appointments",
    GET_BY_ID: (id: string) => `/appointments/${id}`,
    CREATE: "/appointments",
    UPDATE: (id: string) => `/appointments/${id}`,
    DELETE: (id: string) => `/appointments/${id}`,
  },

  // Hospitalization endpoints
  HOSPITALIZATIONS: {
    GET_ALL: "/hospitalizations",
    GET_BY_ID: (id: string) => `/hospitalizations/${id}`,
    CREATE: "/hospitalizations",
    UPDATE: (id: string) => `/hospitalizations/${id}`,
    DELETE: (id: string) => `/hospitalizations/${id}`,
  },

  // Consultation endpoints
  CONSULTATIONS: {
    GET_ALL: "/consultations",
    GET_BY_ID: (id: string) => `/consultations/${id}`,
    CREATE: "/consultations",
    UPDATE: (id: string) => `/consultations/${id}`,
    DELETE: (id: string) => `/consultations/${id}`,
  },

  // Billing/Payment endpoints
  BILLING: {
    PAYMENTS: "/payments",
    INVOICES: "/billing/invoices",
    CREATE_PAYMENT: "/payments",
  },

  // Notification endpoints
  NOTIFICATIONS: {
    GET_ALL: "/notifications",
    MARK_AS_READ: (id: string) => `/notifications/${id}/read`,
  },
};

/**
 * Build full URL from endpoint.
 */
export const buildUrl = (endpoint: string): string => {
  const baseUrl = API_CONFIG.BASE_URL.replace(/\/+$/, "");
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

  return `${baseUrl}${path}`;
};

const getCookie = (name: string): string | null => {
  if (typeof document === "undefined") {
    return null;
  }

  const prefix = `${name}=`;

  return (
    document.cookie
      .split(";")
      .map((value) => value.trim())
      .find((value) => value.startsWith(prefix))
      ?.slice(prefix.length) ?? null
  );
};

// Access tokens are deliberately never exposed to JavaScript.
// This function is retained only for compatibility with callers
// that previously read localStorage.
export const getAuthToken = (): string | null => null;

/**
 * Adds the non-sensitive CSRF value required for
 * cookie-authenticated writes.
 */
export const getAuthHeaders = (): Record<string, string> => {
  const csrfToken = getCookie("aulia_csrf_token");

  return csrfToken
    ? {
        "X-CSRF-Token": csrfToken,
      }
    : {};
};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public statusText: string,
    public body: any,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Shows the failure as a notice the user understands: a title and an icon
 * for the kind of problem, the explanation, what to do, and the reference of
 * an unexpected server error. Never a raw "Internal server error".
 */
const reportApiFailure = (
  endpoint: string,
  method: string,
  failure: FailureInput,
) => {
  if (typeof window === "undefined" || isBackgroundEndpoint(endpoint)) {
    return;
  }
  const notice = presentApiFailure({ ...failure, method });
  window.dispatchEvent(
    new CustomEvent("aulia:action-feedback", {
      detail: { kind: "error", ...notice, endpoint, method },
    }),
  );
};

const reportApiSuccess = (
  endpoint: string,
  method: string,
) => {
  if (
    typeof window === "undefined" ||
    method === "GET" ||
    // Read-only POSTs (safety checks) save nothing: no "action enregistrée" notice.
    /\/check(?:\?|$)/.test(endpoint) ||
    isBackgroundEndpoint(endpoint)
  ) {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("aulia:action-feedback", {
      detail: {
        kind: "success",
        title: "Action enregistrée",
        message:
          "L’action a été traitée avec succès et les données ont été enregistrées.",
        endpoint,
        method,
      },
    }),
  );
};

/**
 * Reads a successful HTTP response safely.
 *
 * Supported cases:
 * - JSON response
 * - text response
 * - 204 No Content
 * - 205 Reset Content
 * - 200/201 with an empty body
 */
const parseSuccessfulResponse = async <T>(
  response: Response,
  endpoint: string,
): Promise<T> => {
  // HTTP explicitly defines these responses as having no useful body.
  if (
    response.status === 204 ||
    response.status === 205
  ) {
    return undefined as T;
  }

  const contentLength =
    response.headers.get("content-length");

  if (contentLength === "0") {
    return undefined as T;
  }

  /*
   * Read the body once as text.
   *
   * Calling response.json() directly on an empty response throws:
   * "Unexpected end of JSON input".
   */
  const rawBody = await response.text();

  if (!rawBody.trim()) {
    return undefined as T;
  }

  const contentType =
    response.headers.get("content-type") || "";

  if (
    contentType
      .toLowerCase()
      .includes("application/json")
  ) {
    try {
      return JSON.parse(rawBody) as T;
    } catch {
      throw new Error(
        `Réponse JSON invalide reçue depuis ${endpoint}.`,
      );
    }
  }

  // Some successful endpoints can legitimately return plain text.
  return rawBody as T;
};

/**
 * Enhanced fetch with:
 * - cookie authentication
 * - CSRF protection
 * - access-token refresh
 * - timeout handling
 * - API error normalization
 * - safe parsing of empty responses
 */
let refreshInFlight: Promise<boolean> | null = null;

const refreshSessionOnce = (): Promise<boolean> => {
  if (!refreshInFlight) {
    refreshInFlight = fetch(buildUrl("/auth/refresh"), {
      method: "POST",
      credentials: "include",
      headers: getAuthHeaders(),
    })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

export const apiFetch = async <T = any>(
  endpoint: string,
  options?: RequestInit,
  timeout: number = 10000,
  /** Network failures are handled by the caller (offline queue): no failure notice. */
  silentNetworkErrors: boolean = false,
): Promise<T> => {
  const url = buildUrl(endpoint);

  const method = (
    options?.method || "GET"
  ).toUpperCase();

  // Off duty (departure validated): the session reads but never writes.
  if (isWriteBlocked(endpoint, method)) {
    throw new Error(OFF_DUTY_MESSAGE);
  }

  const requestHeaders = () => ({
    ...(typeof FormData !== "undefined" && options?.body instanceof FormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...getAuthHeaders(),
    ...(options?.headers as Record<string, string>),
  });

  const controller = new AbortController();

  const timeoutId = setTimeout(
    () => controller.abort(),
    timeout,
  );

  try {
    const execute = (
      headers: Record<string, string>,
    ) =>
      fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
        credentials: "include",
      });

    let response = await execute(
      requestHeaders(),
    );

    /*
     * Access tokens are intentionally short-lived.
     *
     * A normal clinical action must not fail simply because
     * the tab remained open for more than the access-token
     * lifetime.
     *
     * Renew once through the HttpOnly refresh cookie, then
     * replay the exact request with the freshly-issued CSRF
     * value.
     *
     * Session-establishment/destruction endpoints must never
     * refresh themselves, preventing refresh loops.
     */
    const canRefresh = ![
      "/auth/login",
      "/auth/refresh",
      "/auth/logout",
      "/auth/csrf",
    ].includes(endpoint);

    if (
      response.status === 401 &&
      canRefresh
    ) {
      if (await refreshSessionOnce()) {
        response = await execute(
          requestHeaders(),
        );
      }
    }

    clearTimeout(timeoutId);

    /*
     * HTTP errors.
     *
     * Error responses are allowed to have either JSON,
     * text, or no body at all.
     */
    if (!response.ok) {
      let errorData: any = {};

      const rawErrorBody =
        await response.text().catch(() => "");

      if (rawErrorBody.trim()) {
        try {
          errorData = JSON.parse(rawErrorBody);
        } catch {
          errorData = {
            message: rawErrorBody,
          };
        }
      }

      // The message every screen shows: the server's own explanation when it
      // gave one, otherwise a French description of the kind of error.
      const notice = presentApiFailure({ status: response.status, body: errorData, method });
      const message = notice.message;

      // Prescription safety alerts are shown by their own dialog, with the
      // justification field, not by the generic failure notice.
      if (errorData?.code !== "PRESCRIPTION_SAFETY_ALERTS") {
        reportApiFailure(
          endpoint,
          method,
          { status: response.status, body: errorData },
        );
      }

      throw new ApiError(
        message,
        response.status,
        response.statusText,
        errorData,
      );
    }

    /*
     * Successful responses.
     *
     * Crucially, do not blindly call response.json().
     * DELETE/PATCH/session endpoints can legitimately return
     * 204 or another successful empty response.
     */
    const data =
      await parseSuccessfulResponse<T>(
        response,
        endpoint,
      );

    reportApiSuccess(
      endpoint,
      method,
    );

    return data;
  } catch (error: any) {
    clearTimeout(timeoutId);

    if (error?.name === "AbortError") {
      const notice = presentApiFailure({ kind: "timeout", method });

      if (!silentNetworkErrors) {
        reportApiFailure(endpoint, method, { kind: "timeout" });
      }

      throw new Error(`${notice.title}. ${notice.message}`);
    }

    /*
     * ApiError has already been reported above.
     * Avoid displaying the same error twice.
     */
    if (!(error instanceof ApiError) && !silentNetworkErrors) {
      // fetch() rejects with a TypeError when the server cannot be reached at all.
      reportApiFailure(
        endpoint,
        method,
        error instanceof TypeError
          ? { kind: "network", message: error.message }
          : { status: 500, message: error instanceof Error ? error.message : undefined },
      );
    }

    throw error;
  }
};
