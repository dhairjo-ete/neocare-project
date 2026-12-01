const nodemailer = require("nodemailer");
const crypto = require("crypto");

function generateVerificationToken() {
  return crypto.randomBytes(32).toString("hex");
}

function getFrontendUrl() {
  if (process.env.FRONTEND_URL && !process.env.FRONTEND_URL.includes("localhost")) {
    return process.env.FRONTEND_URL.trim().replace(/\/+$/, "");
  }
  if (process.env.NODE_ENV === "production") {
    return "https://neocaretelemetry.netlify.app";
  }
  return (process.env.FRONTEND_URL || "http://localhost:5173").trim().replace(/\/+$/, "");
}

function parseFromHeader(fromRaw, defaultName = "NeoCare Platform", fallbackEmail = "admin.neocare@gmail.com") {
  const raw = (fromRaw || "").trim();
  const angleMatch = raw.match(/^(?:"?([^"]*)"?\s*)?<([^>]+)>$/);
  if (angleMatch) {
    return { name: angleMatch[1]?.trim() || defaultName, email: angleMatch[2].trim() };
  }
  if (raw.includes("@")) {
    return { name: defaultName, email: raw };
  }
  return { name: defaultName, email: fallbackEmail };
}

/**
 * Unified email dispatcher with HTTPS API priority (Render Free Tier blocks outbound SMTP ports 25/465/587)
 * Order:
 * 1. Brevo HTTP API (BREVO_API_KEY) — Port 443, 300 free/day to any recipient
 * 2. Resend HTTP API (RESEND_API_KEY) — Port 443
 * 3. Custom Email HTTPS Webhook (EMAIL_WEBHOOK_URL, e.g. Google Apps Script Gmail relay) — Port 443
 * 4. Standard SMTP via Nodemailer (local dev or paid server tiers)
 * 5. Ethereal dev test fallback (unless requireConfigured = true)
 */
async function dispatchEmail({ to, subject, text, html, senderName = "NeoCare Platform", requireConfigured = false }) {
  const fromRaw = process.env.SMTP_FROM || process.env.SMTP_USER || "admin.neocare@gmail.com";
  const sender = parseFromHeader(fromRaw, senderName);
  const errors = [];

  // 1. Brevo Transactional Email API (HTTPS Port 443)
  if (process.env.BREVO_API_KEY) {
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": process.env.BREVO_API_KEY.trim(),
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify({
          sender: { name: sender.name, email: sender.email },
          to: [{ email: to }],
          subject,
          htmlContent: html,
          textContent: text || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.messageId) {
        console.log(`[EMAIL SENT via Brevo] To: ${to} | ID: ${data.messageId}`);
        return { success: true, emailSent: true, provider: "Brevo", messageId: data.messageId };
      }
      errors.push(`Brevo: ${data.message || `HTTP ${response.status}`}`);
    } catch (err) {
      errors.push(`Brevo: ${err.message}`);
    }
  }

  // 2. Resend HTTP API (HTTPS Port 443)
  if (process.env.RESEND_API_KEY) {
    try {
      const fromHeader = process.env.RESEND_FROM || `${sender.name} <${sender.email}>`;
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.RESEND_API_KEY.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromHeader,
          to: [to],
          subject,
          html,
          text: text || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.id) {
        console.log(`[EMAIL SENT via Resend] To: ${to} | ID: ${data.id}`);
        return { success: true, emailSent: true, provider: "Resend", messageId: data.id };
      }
      errors.push(`Resend: ${data.message || `HTTP ${response.status}`}`);
    } catch (err) {
      errors.push(`Resend: ${err.message}`);
    }
  }

  // 3. Google Apps Script / Custom HTTPS Email Relay (HTTPS Port 443)
  if (process.env.EMAIL_WEBHOOK_URL) {
    try {
      const response = await fetch(process.env.EMAIL_WEBHOOK_URL.trim(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: (process.env.EMAIL_WEBHOOK_SECRET || "").trim(),
          to,
          subject,
          html,
          text: text || "",
          senderName: sender.name,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.success !== false) {
        console.log(`[EMAIL SENT via Webhook] To: ${to}`);
        return { success: true, emailSent: true, provider: "EmailWebhook", messageId: data.messageId || "webhook-ok" };
      }
      errors.push(`EmailWebhook: ${data.error || `HTTP ${response.status}`}`);
    } catch (err) {
      errors.push(`EmailWebhook: ${err.message}`);
    }
  }

  // 4. Standard SMTP via Nodemailer (works locally; Render Free Tier blocks ports 25/465/587)
  const smtpHost = process.env.SMTP_HOST ? process.env.SMTP_HOST.trim() : null;
  const smtpUser = process.env.SMTP_USER ? process.env.SMTP_USER.trim() : null;
  const smtpPass = process.env.SMTP_PASS ? process.env.SMTP_PASS.trim() : null;
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpSecure = process.env.SMTP_SECURE === "true" || smtpPort === 465;

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transportConfig = {
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
      };
      if (smtpHost.includes("gmail")) {
        transportConfig.service = "gmail";
      }
      const transporter = nodemailer.createTransport(transportConfig);
      const fromAddress = process.env.SMTP_FROM || `"${senderName}" <${smtpUser}>`;
      const info = await transporter.sendMail({
        from: fromAddress,
        to,
        subject,
        text: text || undefined,
        html,
      });
      console.log(`[EMAIL SENT via SMTP] To: ${to} | Message ID: ${info.messageId}`);
      return { success: true, emailSent: true, provider: "SMTP", messageId: info.messageId };
    } catch (err) {
      console.error(`[SMTP ERROR] Failed for ${to}: ${err.message}`);
      if (err.code === "EAUTH") {
        console.error("[SMTP ERROR TROUBLESHOOTING] Authentication failed! Use a Gmail App Password.");
      }
      errors.push(`SMTP: ${err.message}`);
    }
  } else if (!requireConfigured && errors.length === 0) {
    try {
      const testAccount = await nodemailer.createTestAccount();
      const transporter = nodemailer.createTransport({
        host: "smtp.ethereal.email",
        port: 587,
        secure: false,
        auth: { user: testAccount.user, pass: testAccount.pass },
      });
      const info = await transporter.sendMail({
        from: `"${senderName}" <${testAccount.user}>`,
        to,
        subject,
        text: text || undefined,
        html,
      });
      const previewUrl = nodemailer.getTestMessageUrl(info);
      console.log(`[ETHEREAL PREVIEW URL] ${previewUrl}`);
      return { success: true, emailSent: true, provider: "Ethereal", previewUrl, messageId: info.messageId };
    } catch (err) {
      errors.push(`Ethereal: ${err.message}`);
    }
  }

  return {
    success: false,
    emailSent: false,
    error: errors.join(" | ") || "No email delivery provider configured.",
  };
}

async function sendVerificationEmail({ toEmail, recipientName, role, hospitalName, token }) {
  const frontendUrl = getFrontendUrl();
  const verifyUrl = `${frontendUrl}/verify-email?token=${token}`;

  console.log("\n=======================================================");
  console.log(`[EMAIL SERVICE] Preparing Email Verification for ${toEmail}`);
  console.log(`[RECIPIENT] ${recipientName} (${role.toUpperCase()})`);
  if (hospitalName) console.log(`[HOSPITAL] ${hospitalName}`);
  console.log(`[VERIFY LINK] ${verifyUrl}`);

  const subject = role === "hospital_admin"
    ? `[NeoCare] Verify Your Hospital Admin Account — ${hospitalName || "NeoCare"}`
    : `[NeoCare] Verify Your Email Address — ${hospitalName || "NeoCare"}`;

  const senderText = role === "hospital_admin"
    ? "NeoCare System Administrator"
    : `${hospitalName || "Hospital Admin"} via NeoCare`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
      <h2 style="color: #0f172a; margin-top: 0;">Welcome to NeoCare Platform</h2>
      <p style="color: #475569; font-size: 15px;">Hello <strong>${recipientName}</strong>,</p>
      <p style="color: #475569; font-size: 15px;">
        You have registered as a <strong>${role.replace("_", " ").toUpperCase()}</strong> ${hospitalName ? `for <strong>${hospitalName}</strong>` : ""}.
      </p>
      <p style="color: #475569; font-size: 15px;">
        Please click the button below to verify your email address and initiate account activation:
      </p>
      <div style="text-align: center; margin: 28px 0;">
        <a href="${verifyUrl}" style="background-color: #0284c7; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 15px; display: inline-block;">Verify Email Account</a>
      </div>
      ${["doctor", "nurse"].includes(role) ? `
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 12px 14px; margin: 18px 0; font-size: 13px; color: #334155; line-height: 1.5;">
          <strong>First-Time Login Note:</strong> You do not need to create a password now. Your Medical / Nursing License Number will serve as your initial login password. Once your account is approved by your Hospital In-Charge, sign in using your email and license number; you will then be prompted to set your personal permanent password.
        </div>
      ` : ""}
      <p style="color: #64748b; font-size: 13px; word-break: break-all;">
        Or copy and paste this link in your browser:<br/>
        <a href="${verifyUrl}" style="color: #0284c7;">${verifyUrl}</a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">Sent by ${senderText} • NeoCare IoT Neonatal Monitoring</p>
    </div>
  `;

  const result = await dispatchEmail({ to: toEmail, subject, html, senderName: "NeoCare Platform" });
  console.log("=======================================================\n");
  return { ...result, verifyUrl };
}

async function sendStaffWelcomeEmail({ toEmail, recipientName, role, hospitalName, temporaryPassword }) {
  const frontendUrl = getFrontendUrl();
  const loginUrl = `${frontendUrl}/login`;
  const roleLabel = role === "doctor" ? "Attending Physician / Doctor" : "Clinical Duty Nurse";

  console.log("\n=======================================================");
  console.log(`[EMAIL SERVICE] Sending Staff Welcome & Credentials to ${toEmail}`);

  const subject = `Welcome to NeoCare NICU - Your Clinical Staff Account at ${hospitalName}`;
  const html = `
    <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background: #ffffff;">
      <div style="border-bottom: 2px solid #e11d48; padding-bottom: 12px; margin-bottom: 20px;">
        <h2 style="color: #0f172a; margin: 0; font-size: 20px;">NeoCare Neonatal Telemetry System</h2>
        <p style="color: #64748b; font-size: 13px; margin: 4px 0 0;">Specialized Clinical Inpatient Management</p>
      </div>
      <p style="color: #334155; font-size: 15px; line-height: 1.5;">Hello <strong>${recipientName}</strong>,</p>
      <p style="color: #334155; font-size: 14px; line-height: 1.5;">
        Your clinical staff account as an <strong>${roleLabel}</strong> has been registered and approved by your Hospital In-Charge at <strong>${hospitalName}</strong>.
      </p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; margin: 20px 0;">
        <h4 style="margin: 0 0 10px; color: #0f172a; font-size: 14px;">Your Official Login Credentials:</h4>
        <p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Login Portal:</strong> Staff (Doctor / Nurse)</p>
        <p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Login Email:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px;">${toEmail}</code></p>
        <p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Initial Temporary Password:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px; color: #0284c7; font-weight: bold;">${temporaryPassword}</code> (Medical / Nursing License No.)</p>
      </div>
      <div style="text-align: center; margin: 24px 0;">
        <a href="${loginUrl}" style="background-color: #0284c7; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
          Sign in to NeoCare Portal
        </a>
      </div>
      <p style="color: #64748b; font-size: 12.5px; line-height: 1.5;">
        <strong>Security Notice:</strong> Your Medical License Number serves as your initial password for first-time login. Immediately upon signing in, you will be prompted to set your personal permanent password for future logins.
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">Sent by NeoCare Platform • ${hospitalName}</p>
    </div>
  `;

  return dispatchEmail({ to: toEmail, subject, html, senderName: "NeoCare Platform" });
}

async function sendClinicalAlertEmail({
  toEmail,
  recipientName,
  patientName,
  incubatorLabel,
  condition,
  severity,
  advisoryText,
}) {
  if (!toEmail) {
    return { success: false, emailSent: false, error: "No recipient email address" };
  }

  const isCritical = severity === "critical";
  const priorityTag = isCritical ? "HIGH PRIORITY" : "Clinical Notice";
  const subject = `[NeoCare ${priorityTag}] ${patientName || "Infant"} (${incubatorLabel || "NICU"}) - ${condition || "Alert"}`;

  const formattedHtmlBody = String(advisoryText || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*(.*?)\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br />");

  const html = `
    <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 620px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 10px; background: #ffffff;">
      <div style="border-bottom: 3px solid ${isCritical ? "#e11d48" : "#d97706"}; padding-bottom: 12px; margin-bottom: 18px;">
        <h2 style="color: ${isCritical ? "#be123c" : "#b45309"}; margin: 0; font-size: 18px;">
          🩺 NeoCare Clinical Advisory : ${isCritical ? "High Priority" : "Clinical Notice"}
        </h2>
        <p style="color: #64748b; font-size: 12.5px; margin: 4px 0 0;">NeoCare Neonatal Incubator Monitoring System</p>
      </div>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; color: #1e293b; font-size: 14px; line-height: 1.6;">
        ${formattedHtmlBody}
      </div>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
      <p style="color: #94a3b8; font-size: 11.5px; margin: 0;">Automated Clinical Backup Notification • NeoCare</p>
    </div>
  `;

  return dispatchEmail({
    to: toEmail,
    subject,
    text: advisoryText,
    html,
    senderName: "NeoCare Clinical System",
    requireConfigured: true,
  });
}

async function sendPasswordResetEmail({ toEmail, recipientName, role, token, isAdminPortal = false }) {
  const frontendUrl = getFrontendUrl();
  const resetUrl = `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}${isAdminPortal ? "&portal=admin" : ""}`;

  console.log("\n=======================================================");
  console.log(`[EMAIL SERVICE] Preparing Password Reset for ${toEmail}`);
  console.log(`[RECIPIENT] ${recipientName} (${String(role || "").toUpperCase()})`);

  const roleLabel = String(role || "User").replace(/_/g, " ").toUpperCase();
  const subject = `[NeoCare] Reset Your Account Password`;
  const text = `Hello ${recipientName || "User"},\n\nReset your NeoCare password using this link (expires in 1 hour):\n${resetUrl}\n\nIf you did not request this, ignore this email.\n\nNeoCare Neonatal Incubator Monitoring System`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
      <h2 style="color: #0f172a; margin-top: 0;">NeoCare Password Reset</h2>
      <p style="color: #475569; font-size: 15px;">Hello <strong>${recipientName || "User"}</strong>,</p>
      <p style="color: #475569; font-size: 15px;">
        We received a request to reset the password for your <strong>${roleLabel}</strong> account on the NeoCare platform.
      </p>
      <div style="text-align: center; margin: 28px 0;">
        <a href="${resetUrl}" style="background-color: #0284c7; color: #ffffff; padding: 12px 26px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 15px; display: inline-block;">
          Reset Password
        </a>
      </div>
      <p style="color: #64748b; font-size: 13px; line-height: 1.5;">
        This link expires in <strong>1 hour</strong>. If you did not request a password reset, you can safely ignore this email—your existing password remains unchanged.
      </p>
      <p style="color: #64748b; font-size: 12.5px; word-break: break-all;">
        Or copy and paste this link into your browser:<br/>
        <a href="${resetUrl}" style="color: #0284c7;">${resetUrl}</a>
      </p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">NeoCare Neonatal Incubator Monitoring System</p>
    </div>
  `;

  return dispatchEmail({ to: toEmail, subject, text, html, senderName: "NeoCare Platform" });
}

async function sendAccountApprovedEmail({
  toEmail,
  recipientName,
  role,
  hospitalName,
  approvedByName,
  mustChangePassword = false,
}) {
  if (!toEmail) {
    return { success: false, emailSent: false, error: "No recipient email address" };
  }

  const frontendUrl = getFrontendUrl();
  const loginUrl = `${frontendUrl}/login`;

  const roleLabels = {
    hospital_admin: "Hospital In-Charge",
    doctor: "Attending Physician / Doctor",
    nurse: "Clinical Duty Nurse",
  };
  const roleLabel = roleLabels[role] || String(role || "Staff").replace(/_/g, " ").toUpperCase();
  const portalTab = role === "hospital_admin" ? "Hospital In-Charge" : "Doctor / Nurse";
  const approverText = role === "hospital_admin"
    ? (approvedByName ? `${approvedByName} (Platform System Administrator)` : "Platform System Administrator")
    : (approvedByName ? `${approvedByName} (Hospital In-Charge)` : "your Hospital In-Charge");

  console.log("\n=======================================================");
  console.log(`[EMAIL SERVICE] Sending Account Approval Confirmation to ${toEmail}`);
  console.log(`[RECIPIENT] ${recipientName} (${roleLabel})`);

  const subject = hospitalName
    ? `[NeoCare] Account Approved — ${hospitalName}`
    : `[NeoCare] Account Approved & Activated`;

  const licenseNoteText = (["doctor", "nurse"].includes(role) && mustChangePassword)
    ? "\nFirst-Time Sign In: If this is your first login, use your Medical / Nursing License Number as your initial password—you will be prompted to create your permanent password.\n"
    : "";

  const text =
    `Hello ${recipientName || "User"},\n\n` +
    `Congratulations! Your ${roleLabel} account${hospitalName ? ` for ${hospitalName}` : ""} has been approved by ${approverText} and is now active.\n\n` +
    `Login Email: ${toEmail}\n` +
    `Portal Tab: ${portalTab}\n` +
    `Login URL: ${loginUrl}\n` +
    licenseNoteText +
    `\nNeoCare Neonatal Incubator Monitoring System`;

  const licenseNoteHtml = (["doctor", "nurse"].includes(role) && mustChangePassword)
    ? `
      <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; padding: 12px 14px; margin: 16px 0; font-size: 13px; color: #0c4a6e; line-height: 1.5;">
        <strong>First-Time Sign In:</strong> Use your <strong>Medical / Nursing License Number</strong> as your initial password if you haven't set a personal password yet. You will be prompted to set a permanent password right after logging in.
      </div>
    `
    : "";

  const html = `
    <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 10px; background: #ffffff;">
      <div style="border-bottom: 3px solid #16a34a; padding-bottom: 12px; margin-bottom: 18px;">
        <h2 style="color: #15803d; margin: 0; font-size: 20px;">Account Approved &amp; Activated</h2>
        <p style="color: #64748b; font-size: 13px; margin: 4px 0 0;">NeoCare Neonatal Incubator Monitoring System</p>
      </div>
      <p style="color: #334155; font-size: 15px; line-height: 1.5;">Hello <strong>${recipientName || "User"}</strong>,</p>
      <p style="color: #334155; font-size: 14.5px; line-height: 1.55;">
        Your <strong>${roleLabel}</strong> account${hospitalName ? ` at <strong>${hospitalName}</strong>` : ""} has been officially approved by <strong>${approverText}</strong>. Your account is now active and ready to use.
      </p>
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 14px 16px; margin: 18px 0;">
        <p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Login Portal:</strong> ${portalTab}</p>
        <p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Registered Email:</strong> <code style="background: #e2e8f0; padding: 2px 6px; border-radius: 4px;">${toEmail}</code></p>
        ${hospitalName ? `<p style="margin: 4px 0; font-size: 13.5px; color: #334155;"><strong>Hospital:</strong> ${hospitalName}</p>` : ""}
      </div>
      ${licenseNoteHtml}
      <div style="text-align: center; margin: 24px 0;">
        <a href="${loginUrl}" style="background-color: #16a34a; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 14.5px; display: inline-block;">
          Sign in to NeoCare Portal
        </a>
      </div>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 22px 0;" />
      <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">NeoCare Neonatal Incubator Monitoring System</p>
    </div>
  `;

  return dispatchEmail({ to: toEmail, subject, text, html, senderName: "NeoCare Platform" });
}

module.exports = {
  generateVerificationToken,
  sendVerificationEmail,
  sendStaffWelcomeEmail,
  sendClinicalAlertEmail,
  sendPasswordResetEmail,
  sendAccountApprovedEmail,
};
