import axios from "axios";
import { removeToken } from "./auth";

// ─── API Base URL Resolution ─────────────────────────────────────────────────
const rawEnvUrl = (import.meta.env.VITE_API_URL || "").trim().replace(/\/+$/, "");
const isPlaceholderUrl = rawEnvUrl.includes("your-backend.onrender.com");
const isDev = import.meta.env.DEV;

// Only fall back to localhost during local development.
// In production builds, require VITE_API_URL to be explicitly configured.
export const API_BASE_URL =
  rawEnvUrl && !isPlaceholderUrl
    ? rawEnvUrl
    : isDev
      ? "http://localhost:8000"
      : "";

export const IS_API_CONFIGURED = Boolean(API_BASE_URL);

const UNCONFIGURED_MESSAGE =
  "Backend API URL is not configured. Set VITE_API_URL in your Vercel environment variables and redeploy.";

// ─── Axios Instance ───────────────────────────────────────────────────────────
const api = axios.create({
  baseURL: API_BASE_URL || undefined,
  headers: { "Content-Type": "application/json" },
  timeout: 45000, // 45s timeout for AI multi-step calls and cold starts
});

const RETRYABLE_METHODS = new Set(["get", "head", "options"]);
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const MAX_TRANSIENT_RETRIES = 2;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ─── Request Interceptor ─────────────────────────────────────────────────────
// Block unconfigured production requests early & attach JWT token automatically
api.interceptors.request.use(
  (config) => {
    if (!IS_API_CONFIGURED) {
      const cfgErr = new Error(UNCONFIGURED_MESSAGE);
      cfgErr.code = "ERR_API_UNCONFIGURED";
      return Promise.reject(cfgErr);
    }
    const token = localStorage.getItem("token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// ─── Response Interceptor ────────────────────────────────────────────────────
// 1. Bounded exponential backoff retry for safe/idempotent requests on transient errors
// 2. Auto-logout + redirect on 401 Unauthorized (expired/invalid token)
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error?.config;
    const status = error?.response?.status;
    const method = (config?.method || "").toLowerCase();

    const isTransient =
      error?.code !== "ERR_API_UNCONFIGURED" &&
      (!error?.response || RETRYABLE_STATUSES.has(status));

    if (
      config &&
      !config.__skipRetry &&
      RETRYABLE_METHODS.has(method) &&
      isTransient
    ) {
      const attempt = config.__retryCount || 0;
      const maxRetries = typeof config.__maxRetries === "number"
        ? config.__maxRetries
        : MAX_TRANSIENT_RETRIES;
      if (attempt < maxRetries) {
        config.__retryCount = attempt + 1;
        const backoffMs = 1500 * Math.pow(2, attempt); // 1.5s, 3s
        await sleep(backoffMs);
        return api.request(config);
      }
    }

    if (status === 401) {
      removeToken();
      const publicPaths = ["/", "/login", "/register"];
      if (!publicPaths.includes(window.location.pathname)) {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

// ─── Error Message Helper ─────────────────────────────────────────────────────
/**
 * Extracts a clean, human-readable error message from Axios errors.
 * Handles: unconfigured prod URL, network/CORS failures, timeouts,
 * server detail strings, and FastAPI validation arrays.
 */
export function getApiError(err, fallback = "Something went wrong. Please try again.") {
  if (err?.code === "ERR_API_UNCONFIGURED") {
    return UNCONFIGURED_MESSAGE;
  }

  if (!err?.response) {
    if (err?.code === "ECONNABORTED" || err?.message?.includes("timeout")) {
      return "Request timed out. The backend may be waking up or busy — please try again in a moment.";
    }
    if (isDev) {
      return `Cannot connect to the backend at ${API_BASE_URL}. Make sure the FastAPI server is running.`;
    }
    return "Unable to reach the backend server. Please verify the API is deployed, running, and allows requests from this website.";
  }

  if (err.response.status === 503 && err.response?.data?.database === "disconnected") {
    return "The backend is reachable, but its database is currently unavailable. Please try again shortly.";
  }

  const detail = err.response?.data?.detail;
  if (!detail) return fallback;

  // FastAPI validation errors come as an array of objects
  if (Array.isArray(detail)) {
    return detail.map((d) => d.msg || JSON.stringify(d)).join(", ");
  }

  return String(detail);
}

// ─── Health Check ────────────────────────────────────────────────────────────
/**
 * Pings the real backend /health endpoint (which executes SELECT 1 on the DB).
 * Retries transient failures up to maxRetries with exponential backoff (bounded,
 * NOT a periodic keep-alive ping).
 * Returns { ok, message, reason, dbEngine?, uptimeSeconds? }.
 */
export const checkBackendHealth = async ({ maxRetries = 2 } = {}) => {
  if (!IS_API_CONFIGURED) {
    return { ok: false, message: UNCONFIGURED_MESSAGE, reason: "unconfigured" };
  }
  try {
    const res = await api.get("/health", {
      timeout: 10000,
      __maxRetries: maxRetries,
    });
    const healthy = res.data?.status === "healthy";
    return {
      ok: healthy,
      message: healthy ? "Backend Connected" : "Backend reported an unhealthy state.",
      reason: healthy ? "online" : "degraded",
      dbEngine: res.data?.db_engine,
      uptimeSeconds: res.data?.uptime_seconds,
    };
  } catch (err) {
    if (err?.response?.status === 503) {
      return {
        ok: false,
        message: "Backend is online, but the database is disconnected.",
        reason: "degraded",
      };
    }
    if (err?.code === "ECONNABORTED" || err?.message?.includes("timeout")) {
      return {
        ok: false,
        message: "Backend server is waking up or timed out — please retry in a moment.",
        reason: "timeout",
      };
    }
    if (isDev) {
      return {
        ok: false,
        message: `Backend offline — start the FastAPI server at ${API_BASE_URL}`,
        reason: "offline",
      };
    }
    return {
      ok: false,
      message: "Backend server unreachable — verify deployment status and CORS settings.",
      reason: "offline",
    };
  }
};

// ─── Auth Endpoints ──────────────────────────────────────────────────────────
export const registerUser = (data) =>
  api.post("/auth/register", data);

export const loginUser = (data) =>
  api.post(
    "/auth/login",
    new URLSearchParams({ username: data.email, password: data.password }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

export const getProfile = () => api.get("/auth/profile");

// ─── Interview Endpoints ─────────────────────────────────────────────────────
export const generateQuestion = (category) =>
  api.post("/interview/generate-question", { category });

// ─── Analysis Endpoints ──────────────────────────────────────────────────────
export const analyzeAnswer = (question, answer) =>
  api.post("/analysis/analyze-answer", { question, answer });

// ─── Advanced: Voice Interview ───────────────────────────────────────────────
export const analyzeVoice = async (question, transcript) => {
  try {
    return await api.post("/voice/analyze", { question, transcript });
  } catch (err) {
    if (err.response?.status === 404) {
      return await api.post("/advanced/voice/analyze", { question, transcript });
    }
    throw err;
  }
};

// ─── Advanced: Resume Interview & Analysis ─────────────────────────────────────
export const uploadResume = async (file) => {
  const formData = new FormData();
  formData.append("file", file);
  try {
    return await api.post("/resume/upload", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  } catch (err) {
    if (err.response?.status === 404) {
      return await api.post("/advanced/resume/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
    }
    throw err;
  }
};

export const analyzeResume = (data) =>
  api.post("/resume/analyze", data);

export const analyzeResumeAnswer = (question, answer) =>
  api.post("/analysis/analyze-answer", { question, answer });

// ─── AI Mock Interview System ────────────────────────────────────────────────
export const startMockInterview = (interview_type, difficulty, total_questions) =>
  api.post("/mock-interview/start", { interview_type, difficulty, total_questions });

export const submitMockAnswer = (data) =>
  api.post("/mock-interview/submit-answer", data);

export const finishMockInterview = (data) =>
  api.post("/mock-interview/finish", data);

// ─── History & Performance Endpoints ─────────────────────────────────────────
export const getInterviewHistory = (type = "All") =>
  api.get("/interview/history", { params: { type } });

export const getInterviewStats = () =>
  api.get("/interview/performance");

export const getInterviewPerformance = () =>
  api.get("/interview/performance");

export const getInterviewDetails = (id) =>
  api.get(`/interview/history/${id}`);

export const createInterviewHistory = (data) =>
  api.post("/interview/history", data);

export const deleteInterview = (id) =>
  api.delete(`/interview/history/${id}`);

// ─── Dashboard Analytics Endpoints ──────────────────────────────────────────
export const getDashboardAnalytics = () =>
  api.get("/dashboard/analytics");

export const getRecentActivity = () =>
  api.get("/dashboard/recent-activity");

export const getDashboardInsights = () =>
  api.get("/dashboard/insights");

export default api;

