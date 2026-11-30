import { useState } from "react";
import axiosClient from "../api/axiosClient";

export default function ForgotPasswordCard({ defaultEmail = "", portalLabel = "Account", onBack }) {
  const [email, setEmail] = useState(defaultEmail.includes("@") ? defaultEmail : "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");

  async function handleSendReset(e) {
    e.preventDefault();
    setError("");
    setSentMessage("");
    if (!email.trim()) {
      setError("Please enter your registered email address.");
      return;
    }
    setLoading(true);
    try {
      const { data } = await axiosClient.post("/auth/forgot-password", {
        email: email.trim(),
      });
      setSentMessage(
        data?.message || "If an account exists with this email, a password reset link has been sent."
      );
    } catch (err) {
      if (err?.code === "ERR_NETWORK" || !err?.response) {
        setError("Cannot connect to NeoCare server. Please check your network connection.");
      } else {
        setError(err?.response?.data?.error || "Unable to send password reset email.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="login-caption" style={{ marginBottom: 16 }}>
        Enter your registered <strong>{portalLabel}</strong> email address and we will send you a secure password reset link (valid for 1 hour).
      </div>

      {sentMessage && <div className="success-text" style={{ marginBottom: 14 }}>{sentMessage}</div>}
      {error && <div className="error-text" style={{ marginBottom: 14 }}>{error}</div>}

      <form onSubmit={handleSendReset}>
        <div className="field">
          <label htmlFor="forgot-email">Registered Email Address</label>
          <input
            id="forgot-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@hospital.org"
            autoComplete="email"
            required
          />
        </div>

        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? "Sending Reset Email..." : "Send Password Reset Link"}
        </button>
      </form>

      <div style={{ marginTop: 14, textAlign: "center" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--brand, #0284c7)",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
            padding: "4px 8px",
          }}
        >
          &#8592; Back to Login
        </button>
      </div>
    </div>
  );
}
