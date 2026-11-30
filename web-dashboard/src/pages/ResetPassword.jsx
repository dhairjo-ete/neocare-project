import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import axiosClient from "../api/axiosClient";
import PublicHeader from "../components/PublicHeader";

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const portalParam = searchParams.get("portal") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successRole, setSuccessRole] = useState(null);

  const loginPath = portalParam === "admin" || successRole === "system_admin" ? "/admin/login" : "/login";

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (!token) {
      setError("Invalid or missing reset token. Please request a new password reset link.");
      return;
    }
    if (newPassword.trim().length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please re-enter carefully.");
      return;
    }

    setLoading(true);
    try {
      const { data } = await axiosClient.post("/auth/reset-password", {
        token,
        newPassword: newPassword.trim(),
      });
      setSuccessRole(data?.role || "user");
    } catch (err) {
      if (err?.code === "ERR_NETWORK" || !err?.response) {
        setError("Cannot connect to NeoCare server. Please check your network connection.");
      } else {
        setError(err?.response?.data?.error || "Password reset failed. The link may have expired.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <PublicHeader />

      <div className="login-shell">
        <div className="login-panel" style={{ maxWidth: 440 }}>
          {successRole ? (
            <div style={{ textAlign: "center" }}>
              <div className="verify-icon verify-success">✓</div>
              <div className="login-brand">Password Reset!</div>
              <div className="login-caption" style={{ marginBottom: 20 }}>
                Your new password has been saved. You can now sign in on both the web dashboard and desktop workstation.
              </div>
              <Link
                to={loginPath}
                className="btn-primary"
                style={{ display: "inline-block", textDecoration: "none", padding: "10px 32px" }}
              >
                Go to Login
              </Link>
            </div>
          ) : !token ? (
            <div style={{ textAlign: "center" }}>
              <div className="verify-icon verify-error">✕</div>
              <div className="login-brand">Invalid Reset Link</div>
              <div className="error-text" style={{ textAlign: "center", marginBottom: 20 }}>
                No reset token was found in this URL. Please request a fresh password reset email from the login page.
              </div>
              <Link
                to={loginPath}
                className="btn-primary"
                style={{ display: "inline-block", textDecoration: "none", padding: "10px 32px" }}
              >
                Back to Login
              </Link>
            </div>
          ) : (
            <>
              <div className="login-brand">Set New Password</div>
              <div className="login-caption" style={{ marginBottom: 18 }}>
                Enter a new permanent password (minimum 6 characters) for your NeoCare account.
              </div>

              {error && <div className="error-text" style={{ marginBottom: 14 }}>{error}</div>}

              <form onSubmit={handleSubmit}>
                <div className="field">
                  <label htmlFor="reset-new-password">New Password</label>
                  <input
                    id="reset-new-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete="new-password"
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="reset-confirm-password">Confirm New Password</label>
                  <input
                    id="reset-confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    required
                  />
                </div>

                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? "Updating Password..." : "Update Password"}
                </button>
              </form>

              <div className="auth-switch" style={{ marginTop: 16 }}>
                Remembered your password? <Link to={loginPath}>Back to Login</Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
