/**
 * Automated WhatsApp Service for NeoCare NICU Clinical Monitoring
 *
 * Supports multi-provider automated messaging (UltraMsg, Twilio, CallMeBot, Generic Gateway)
 * to deliver instantaneous, simultaneous clinical notifications to Doctors and Duty Nurses.
 */

function sanitizePhoneNumber(phone) {
  if (!phone) return "";
  // Strip spaces, dashes, parentheses, keeping digits and leading +
  const cleaned = String(phone).trim().replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  // Normalize 11-digit Bangladesh local mobile format (01XXXXXXXXX -> +8801XXXXXXXXX)
  if (digits.length === 11 && digits.startsWith("01")) {
    return `+88${digits}`;
  }
  return cleaned;
}

/**
 * Sends a single WhatsApp message via configured backend gateway.
 *
 * @param {Object} options
 * @param {string} options.phone Recipient phone number (e.g. +8801700000000)
 * @param {string} options.message Text message content
 * @param {string} [options.role="clinician"] Recipient role (doctor | nurse | guardian)
 * @returns {Promise<{ success: boolean, provider: string, messageId?: string, error?: string }>}
 */
async function sendWhatsAppMessage({ phone, message, role = "clinician" }) {
  const cleanPhone = sanitizePhoneNumber(phone);
  if (!cleanPhone) {
    return { success: false, provider: "none", error: "Missing or invalid phone number" };
  }

  // Guard: reject empty or trivially short message bodies
  if (!message || message.trim().length < 10) {
    return { success: false, provider: "none", error: `Message body too short or empty (length: ${(message || "").length})` };
  }

  const providerErrors = [];

  // 1. Official Meta WhatsApp Cloud API (Direct from Meta - Zero Ban Risk)
  // https://developers.facebook.com/docs/whatsapp/cloud-api
  if (process.env.WHATSAPP_CLOUD_API_ACCESS_TOKEN && process.env.WHATSAPP_CLOUD_API_PHONE_NUMBER_ID) {
    try {
      const url = `https://graph.facebook.com/v19.0/${process.env.WHATSAPP_CLOUD_API_PHONE_NUMBER_ID}/messages`;
      const recipientPhone = cleanPhone.replace("+", "");

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.WHATSAPP_CLOUD_API_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipientPhone,
          type: "text",
          text: {
            preview_url: false,
            body: message,
          },
        }),
      });

      const data = await response.json();
      if (response.ok && data.messages?.[0]?.id) {
        return { success: true, provider: "MetaCloudAPI", messageId: data.messages[0].id };
      }
      const errMsg = data.error?.message || "Meta API error";
      console.warn(`[WhatsApp Service] MetaCloudAPI failed: ${errMsg}`);
      providerErrors.push(`MetaCloudAPI: ${errMsg}`);
    } catch (err) {
      console.warn(`[WhatsApp Service] MetaCloudAPI error: ${err.message}`);
      providerErrors.push(`MetaCloudAPI: ${err.message}`);
    }
  }

  // 2. UltraMsg Gateway (https://ultramsg.com)
  if (process.env.ULTRAMSG_INSTANCE_ID && process.env.ULTRAMSG_TOKEN) {
    try {
      const url = `https://api.ultramsg.com/${process.env.ULTRAMSG_INSTANCE_ID}/messages/chat`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          token: process.env.ULTRAMSG_TOKEN,
          to: cleanPhone.replace("+", ""),
          body: message,
        }),
      });
      const data = await response.json();
      if (data.sent === "true" || data.id) {
        return { success: true, provider: "UltraMsg", messageId: data.id };
      }
      const errMsg = data.error || data.message || "Failed to send";
      console.warn(`[WhatsApp Service] UltraMsg failed: ${errMsg}`);
      providerErrors.push(`UltraMsg: ${errMsg}`);
    } catch (err) {
      console.warn(`[WhatsApp Service] UltraMsg error: ${err.message}`);
      providerErrors.push(`UltraMsg: ${err.message}`);
    }
  }

  // 3. Green API Gateway (https://green-api.com - Free Developer Instance)
  if (process.env.GREEN_API_ID_INSTANCE && process.env.GREEN_API_API_TOKEN_INSTANCE) {
    try {
      const host = (process.env.GREEN_API_HOST || "https://api.green-api.com").trim().replace(/\/+$/, "");
      const idInstance = process.env.GREEN_API_ID_INSTANCE.trim();
      const tokenInstance = process.env.GREEN_API_API_TOKEN_INSTANCE.trim();
      const url = `${host}/waInstance${idInstance}/sendMessage/${tokenInstance}`;
      const chatId = `${cleanPhone.replace("+", "")}@c.us`;

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: chatId,
          message: message,
        }),
      });
      const data = await response.json();
      if (data.idMessage) {
        return { success: true, provider: "GreenAPI", messageId: data.idMessage };
      }
      const errMsg = data.correspondentsStatus?.description || data.invokeStatus?.description || data.message || JSON.stringify(data);
      console.warn(`[WhatsApp Service] GreenAPI failed: ${errMsg}`);
      providerErrors.push(`GreenAPI: ${errMsg}`);
    } catch (err) {
      console.warn(`[WhatsApp Service] GreenAPI error: ${err.message}`);
      providerErrors.push(`GreenAPI: ${err.message}`);
    }
  }

  // 4. CallMeBot Free Testing API (https://www.callmebot.com)
  if (process.env.CALLMEBOT_API_KEY) {
    try {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(cleanPhone.replace("+", ""))}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(process.env.CALLMEBOT_API_KEY)}`;
      const response = await fetch(url);
      const text = await response.text();
      if (response.ok) {
        return { success: true, provider: "CallMeBot", messageId: text.slice(0, 30) };
      }
      providerErrors.push(`CallMeBot: HTTP ${response.status}`);
    } catch (err) {
      providerErrors.push(`CallMeBot: ${err.message}`);
    }
  }

  // 5. Custom Webhook Gateway (e.g. Baileys / WPPConnect / Evolution API / SMS Gateway)
  const webhookUrl = process.env.WHATSAPP_GATEWAY_URL || process.env.SMS_GATEWAY_URL;
  if (webhookUrl) {
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: cleanPhone,
          message,
          role,
          timestamp: new Date().toISOString(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        return { success: true, provider: "CustomWebhook", messageId: data.id };
      }
      providerErrors.push(`CustomWebhook: HTTP ${response.status}`);
    } catch (err) {
      providerErrors.push(`CustomWebhook: ${err.message}`);
    }
  }

  // 6. All configured gateways failed or none configured
  if (providerErrors.length > 0) {
    return {
      success: false,
      provider: "cascade_failed",
      error: providerErrors.join(" | "),
    };
  }

  console.log(`\n[WhatsApp Service] ⚠️ No active WhatsApp gateway configured. Target (${role.toUpperCase()}): ${cleanPhone}`);
  return {
    success: false,
    provider: "unconfigured",
    simulated: true,
    error: "No WhatsApp gateway credentials configured (add Green-API, Meta Cloud API, or active UltraMsg).",
  };
}

/**
 * Dispatches automated notifications simultaneously to BOTH the assigned Doctor and on-duty Nurse.
 *
 * @param {Object} params
 * @param {string} params.doctorPhone
 * @param {string} params.doctorName
 * @param {string} params.nursePhone
 * @param {string} params.nurseName
 * @param {string} params.docMessage
 * @param {string} params.nurseMessage
 * @returns {Promise<{ doctor: Object, nurse: Object }>}
 */
async function notifyClinicalTeamSimultaneously({
  doctorPhone,
  doctorName,
  nursePhone,
  nurseName,
  docMessage,
  nurseMessage,
}) {
  let docResult = null;
  let nurseResult = null;

  // 1. Dispatch to Doctor
  if (doctorPhone) {
    try {
      const res = await sendWhatsAppMessage({
        phone: doctorPhone,
        message: docMessage,
        role: "doctor",
      });
      docResult = { target: "doctor", recipient: doctorName, phone: doctorPhone, ...res };
    } catch (err) {
      docResult = { target: "doctor", recipient: doctorName, phone: doctorPhone, success: false, error: err.message };
    }
  } else {
    docResult = { target: "doctor", recipient: doctorName || "Attending", success: false, error: "No phone registered" };
  }

  // 2. Brief 350ms throttle to prevent gateway duplicate/concurrency rejections
  if (nursePhone) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    try {
      const res = await sendWhatsAppMessage({
        phone: nursePhone,
        message: nurseMessage,
        role: "nurse",
      });
      nurseResult = { target: "nurse", recipient: nurseName, phone: nursePhone, ...res };
    } catch (err) {
      nurseResult = { target: "nurse", recipient: nurseName, phone: nursePhone, success: false, error: err.message };
    }
  } else {
    nurseResult = { target: "nurse", recipient: nurseName || "Duty Nurse", success: false, error: "No phone registered" };
  }

  console.log(`[WhatsApp Service] Simultaneous Team Dispatch Completed -> Doctor: ${docResult.success ? "✓" : "✗"} | Nurse: ${nurseResult.success ? "✓" : "✗"}`);

  return { doctor: docResult, nurse: nurseResult };
}

module.exports = {
  sanitizePhoneNumber,
  sendWhatsAppMessage,
  notifyClinicalTeamSimultaneously,
};
