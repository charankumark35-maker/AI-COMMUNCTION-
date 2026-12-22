import { useState, useEffect, useCallback } from "react";
import { Wifi, WifiOff, X, RefreshCw } from "lucide-react";
import { checkBackendHealth } from "../services/api";

/**
 * ApiStatusBanner
 * Shows a small dismissible banner indicating whether the backend API is
 * reachable. Auto-dismisses after 4s if healthy.
 */
export default function ApiStatusBanner() {
  const [status, setStatus] = useState("checking"); // "checking" | "online" | "offline"
  const [message, setMessage] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const runHealthCheck = useCallback(async () => {
    setRetrying(true);
    const result = await checkBackendHealth();
    setStatus(result.ok ? "online" : "offline");
    setMessage(result.message || "");
    setRetrying(false);
    return result.ok;
  }, []);

  useEffect(() => {
    let active = true;
    let timer;
    const verify = () => {
      checkBackendHealth({ maxRetries: 2 }).then((result) => {
        if (!active) return;
        setStatus(result.ok ? "online" : "offline");
        setMessage(result.message || "");
        if (result.ok) {
          clearTimeout(timer);
          timer = setTimeout(() => setDismissed(true), 4000);
        } else {
          setDismissed(false);
        }
      });
    };

    const handleBrowserOnline = () => verify();
    const handleBrowserOffline = () => {
      if (!active) return;
      setStatus("offline");
      setMessage("You appear to be offline — check your internet connection.");
      setDismissed(false);
    };

    verify();
    window.addEventListener("online", handleBrowserOnline);
    window.addEventListener("offline", handleBrowserOffline);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("online", handleBrowserOnline);
      window.removeEventListener("offline", handleBrowserOffline);
    };
  }, []);

  if (dismissed || status === "checking") return null;

  if (status === "online") {
    return (
      <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-emerald-900/80 border border-emerald-500/40 text-emerald-300 text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg backdrop-blur-sm">
        <Wifi className="w-3.5 h-3.5 text-emerald-400" />
        <span>Backend Connected</span>
        <button
          onClick={() => setDismissed(true)}
          className="ml-1 text-emerald-500 hover:text-emerald-300 transition-colors"
          aria-label="Dismiss"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  // Offline / unconfigured / timeout
  return (
    <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-red-900/85 border border-red-500/40 text-red-100 text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg backdrop-blur-sm max-w-sm">
      <WifiOff className="w-3.5 h-3.5 text-red-300 flex-shrink-0" />
      <span className="leading-snug">{message || "Unable to connect to the backend server."}</span>
      <button
        onClick={runHealthCheck}
        disabled={retrying}
        className="ml-1 text-red-200 hover:text-white transition-colors flex-shrink-0 disabled:opacity-50"
        aria-label="Retry connection"
        title="Retry connection"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} />
      </button>
      <button
        onClick={() => setDismissed(true)}
        className="text-red-300 hover:text-white transition-colors flex-shrink-0"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
