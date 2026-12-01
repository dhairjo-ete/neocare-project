# NeoCare — Autonomous IoT Neonatal Incubator Telemetry & NICU Management System

> **Neonatal Intensive Care Unit (NICU) real-time monitoring, Hardware-in-the-Loop (HIL) digital twin simulation, Gemini-powered clinical decision support, and multi-channel emergency alerting across Web, Windows Desktop, and Mobile.**

---

## Table of Contents

1. [System Overview & Live Endpoints](#1-system-overview--live-endpoints)
2. [End-to-End System Architecture](#2-end-to-end-system-architecture)
3. [Feature-by-Feature Technology Matrix](#3-feature-by-feature-technology-matrix)
4. [Repository Structure](#4-repository-structure)
5. [How Core Subsystems Work](#5-how-core-subsystems-work)
   - [5.1 Real-Time Telemetry & Digital Twin Engine](#51-real-time-telemetry--digital-twin-engine)
   - [5.2 4-Tier Clinical Alert & Escalation Pipeline](#52-4-tier-clinical-alert--escalation-pipeline)
   - [5.3 Autonomous Clinical AI Agent (Google Gemini)](#53-autonomous-clinical-ai-agent-google-gemini)
   - [5.4 Automated WhatsApp & HTTPS Email Delivery](#54-automated-whatsapp--https-email-delivery)
   - [5.5 Authentication, RBAC & Account Lifecycle](#55-authentication-rbac--account-lifecycle)
6. [Database Schema (MongoDB Atlas)](#6-database-schema-mongodb-atlas)
7. [REST API & Socket.IO Event Reference](#7-rest-api--socketio-event-reference)
8. [Environment Variables Reference](#8-environment-variables-reference)
9. [Installation, Development & Building the `.exe`](#9-installation-development--building-the-exe)

---

## 1. System Overview & Live Endpoints

| Surface | Platform / Technology | Live / Artifact Location |
| :--- | :--- | :--- |
| **Cloud Backend API & AI Engine** | Node.js, Express 4, Socket.IO 4, Render | `https://neocare-backend-saqj.onrender.com` |
| **Web Dashboard** | React 18, Vite 5, Netlify | `https://neocaretelemetry.netlify.app` |
| **Windows Desktop Workstation** | Electron 44 + NSIS Installer | `web-dashboard/release/NeoCare Setup 1.0.0.exe` |
| **Mobile Companion App** | React Native 0.74 + Expo 51 | `mobile-app/` |
| **IoT MQTT Broker** | HiveMQ Cloud (MQTT over TLS, Port `8883`) | `mqtts://<cluster>.hivemq.cloud:8883` |
| **Database** | MongoDB Atlas (Mongoose 8) | Cluster `neocare` |

---

## 2. End-to-End System Architecture

```mermaid
flowchart TB
    subgraph Edge["1. Data Producers (Incubator Layer)"]
        HW["Physical Incubator Sensors / ESP32\n(or simulator/simulator.py)"]
        TWIN["Built-In Neonatal Digital Twin\n(telemetrySimulator.js)"]
    end

    subgraph Broker["2. IoT Messaging"]
        MQTT["HiveMQ Cloud Broker\nMQTTS Port 8883 (TLS)"]
    end

    subgraph Backend["3. Node.js Backend Server (backend/)"]
        INGEST["MQTT Subscriber & Cache\n(config/mqtt.js)"]
        API["Express REST API\n(12 Route Modules + RBAC)"]
        ALERT["Threshold, Debounce &\nEscalation Engine (alertEngine.js)"]
        AI["Gemini Clinical AI Agent\n(@google/genai + Deterministic Fallback)"]
        WA["WhatsApp Cascade Service\n(Meta / UltraMsg / Green-API / CallMeBot)"]
        EMAIL["Unified Email Dispatcher\n(Google Apps Script / Brevo / Resend / SMTP)"]
        FCM["Firebase Cloud Messaging\n(fcm.js)"]
        SOCK["Socket.IO Server\n(Hospital, User & Patient Rooms)"]
    end

    subgraph Data["4. Persistence Layer"]
        MONGO[("MongoDB Atlas\n10 Collections")]
    end

    subgraph Clients["5. Client Applications"]
        WEB["React Web App\n(Netlify)"]
        EXE["Electron Desktop App\n(NeoCare Setup 1.0.0.exe)"]
        MOB["Expo Mobile App\n(iOS / Android)"]
        PHONE["Doctor, Nurse & Guardian\nWhatsApp + Email"]
    end

    HW -->|MQTTS Telemetry| MQTT
    MQTT -->|Subscribe| INGEST
    TWIN -->|Direct Engine + MQTTS Mirror| INGEST
    TWIN --> ALERT
    INGEST --> ALERT
    INGEST --> MONGO
    INGEST --> SOCK

    API <--> MONGO
    API --> SOCK
    API --> EMAIL
    API --> WA

    ALERT --> MONGO
    ALERT --> SOCK
    ALERT --> FCM
    ALERT --> AI
    AI --> WA
    WA -->|Fallback on failure| EMAIL

    SOCK <-->|WebSocket TLS| WEB
    SOCK <-->|WebSocket TLS| EXE
    SOCK <-->|WebSocket TLS| MOB
    API <-->|HTTPS REST + JWT| WEB
    API <-->|HTTPS REST + JWT| EXE
    API <-->|HTTPS REST + JWT| MOB
    FCM --> MOB
    WA --> PHONE
    EMAIL --> PHONE
```

---

## 3. Feature-by-Feature Technology Matrix

| Feature Area | Technologies / Libraries Used | Purpose & Key Files |
| :--- | :--- | :--- |
| **Backend Runtime & HTTP API** | Node.js, Express `^4.19.2`, `express-async-errors`, `cors` | REST endpoints & global async crash protection ([`backend/src/app.js`](backend/src/app.js), [`backend/server.js`](backend/server.js)) |
| **Database & ODM** | MongoDB Atlas, Mongoose `^8.5.0` | Persistent vitals, users, hospitals, wards, incubators, patients, alerts, notes ([`backend/src/config/db.js`](backend/src/config/db.js)) |
| **Real-Time Telemetry Sync** | Socket.IO `^4.7.5` (server & client), JWT socket middleware | Live vitals waveforms, alert popups, notification bell, multi-tab sync ([`backend/src/sockets/socket.js`](backend/src/sockets/socket.js)) |
| **IoT Sensor Messaging** | MQTT `^5.7.0` over TLS (`mqtts://:8883`), HiveMQ Cloud, `paho-mqtt` | Secure hardware ingestion + external simulator bridge ([`backend/src/config/mqtt.js`](backend/src/config/mqtt.js), [`simulator/simulator.py`](simulator/simulator.py)) |
| **Digital Twin Simulation** | Node.js AR-1 stochastic physiology engine, Box-Muller Gaussian noise | Built-in per-bed neonatal vitals, sleep states, clinical syndromes, HIL actuator response ([`backend/src/services/telemetrySimulator.js`](backend/src/services/telemetrySimulator.js)) |
| **Clinical AI Decision Support** | Google Gemini API (`@google/genai` `^2.32.0`, `gemini-flash-lite-latest` cascade) | Artifact vs. decompensation filtering, concise SBAR orders & nurse checklists, guardian admission messages ([`backend/src/services/geminiClinicalAgent.js`](backend/src/services/geminiClinicalAgent.js)) |
| **Automated WhatsApp Alerts** | Green-API, Meta Cloud API v19, UltraMsg, CallMeBot, Custom Webhook | Simultaneous Doctor + Nurse dispatch (`350ms` stagger), Bangladesh phone normalization ([`backend/src/services/whatsappService.js`](backend/src/services/whatsappService.js)) |
| **Email Service (Cloud & Local)** | HTTPS (`fetch` → Google Apps Script / Brevo / Resend), Nodemailer `^10.0.1` | Bypasses Render free-tier SMTP port block; sends verification, approval, welcome, reset & alert backup emails ([`backend/src/services/emailService.js`](backend/src/services/emailService.js)) |
| **Authentication & Security** | `jsonwebtoken` `^9.0.2`, `bcryptjs` `^2.4.3`, Node `crypto` (SHA-256) | 7-day JWT with live DB re-validation per request, bcrypt password hashing, SHA-256 reset tokens ([`backend/src/middleware/verifyToken.js`](backend/src/middleware/verifyToken.js)) |
| **Mobile Push Notifications** | Firebase Cloud Messaging (FCM Legacy HTTP), `expo-notifications` | Background mobile alert delivery ([`backend/src/services/fcm.js`](backend/src/services/fcm.js)) |
| **Web Dashboard UI** | React `^18.3.1`, React Router `^6.25.1`, Axios `^1.7.2`, Vite `^5.3.4` | Responsive clinical portals with light/dark theme ([`web-dashboard/src/`](web-dashboard/src)) |
| **Live Charts & 3D Twin UI** | Recharts `^2.12.7`, custom SVG/Canvas Digital Twin | Multi-vital live waveforms, historical trend charts ([`LiveChart.jsx`](web-dashboard/src/components/LiveChart.jsx), [`DigitalTwin.jsx`](web-dashboard/src/components/DigitalTwin.jsx)) |
| **Clinical PDF Exports** | `jspdf` `^4.2.1` (client-side PDF generation) | Downloadable patient clinical summaries & vitals reports ([`PatientDetail.jsx`](web-dashboard/src/pages/PatientDetail.jsx)) |
| **Browser Audio Alarm** | Native Web Audio API (`AudioContext` sine oscillators) | Gentle dual-tone clinical chimes synced to unacknowledged alerts ([`AlertPanel.jsx`](web-dashboard/src/components/AlertPanel.jsx)) |
| **Windows Desktop App** | Electron `^44.9.1`, `electron-builder` `^26.15.3` (NSIS x64) | Standalone single-instance desktop application (`HashRouter`, external links routed to OS browser) ([`web-dashboard/electron/main.cjs`](web-dashboard/electron/main.cjs)) |
| **Mobile App** | React Native `0.74.5`, Expo `~51.0.0`, `react-native-chart-kit` | Mobile staff monitoring, alerts, and acknowledge flow ([`mobile-app/`](mobile-app)) |

---

## 4. Repository Structure

```text
neocare-project/
├── backend/                          # Node.js + Express + Socket.IO API Server
│   ├── server.js                     # Bootstraps DB, HTTP, Socket.IO, MQTT, Simulator, Escalation Daemon
│   ├── package.json
│   └── src/
│       ├── app.js                    # Express middleware, routes, global error handler
│       ├── config/
│       │   ├── db.js                 # MongoDB Atlas connection pool
│       │   └── mqtt.js               # HiveMQ TLS subscriber, scope cache & phantom-vital guard
│       ├── controllers/              # Route business logic (auth, patients, alerts, users, etc.)
│       ├── middleware/               # verifyToken, requireRole, requireHospitalAssignment, scopeQuery, requireSimulatorKey
│       ├── models/                   # 10 Mongoose schemas (User, Hospital, Ward, Incubator, Patient, etc.)
│       ├── routes/                   # 12 REST API route modules
│       ├── services/
│       │   ├── alertEngine.js        # Thresholds, debouncing, cooldowns, escalation, dispatch orchestration
│       │   ├── geminiClinicalAgent.js# Gemini AI decision support + deterministic fallback engine
│       │   ├── whatsappService.js    # Multi-provider WhatsApp cascade & phone normalization
│       │   ├── emailService.js       # HTTPS + SMTP email relay (verification, approval, reset, alerts)
│       │   ├── telemetrySimulator.js # Autonomous AR-1 neonatal digital twin engine
│       │   ├── dischargeRequests.js  # Discharge workflow resolution
│       │   ├── fcm.js                # Firebase Cloud Messaging push alerts
│       │   └── sms.service.js        # SMS / WhatsApp guardian admission dispatch
│       ├── sockets/socket.js         # Authenticated Socket.IO room isolation & broadcast helpers
│       └── utils/                    # safeCsv, wardGuard
│
├── web-dashboard/                    # React + Vite Web Dashboard & Electron Desktop App
│   ├── package.json                  # Includes Vite scripts + electron-builder NSIS x64 config
│   ├── electron/
│   │   ├── main.cjs                  # Electron single-instance window, external link handler, menu
│   │   ├── preload.cjs               # Safe Electron context bridge
│   │   └── icon.ico / icon.png
│   ├── release/                      # Output directory for NeoCare Setup 1.0.0.exe & win-unpacked/
│   └── src/
│       ├── api/                      # axiosClient.js (auto Render/localhost switching) & socketUrl.js
│       ├── components/               # Dashboard widgets, modals, charts, marquee banner, DigitalTwin
│       ├── context/                  # AuthContext & ThemeContext
│       ├── hooks/                    # useSocket, useDataSync
│       ├── pages/                    # Login, Signup, ResetPassword, Dashboard, Patients, PatientDetail, Admin pages
│       └── utils/                    # clinicalCommunication, desktopNotification, isElectron, safeUrl
│
├── mobile-app/                       # React Native (Expo 51) Companion App
│   ├── App.js
│   └── src/
│
├── simulator/                        # Standalone Python Hardware / MQTT Incubator Simulator
│   ├── simulator.py                  # Auto-discovers occupied beds via /api/incubators/active-simulation-devices
│   └── requirements.txt              # paho-mqtt, python-dotenv, requests
│
├── docs/                             # Architecture & build documentation
├── netlify.toml                      # Netlify SPA build & redirect configuration
└── README.md                         # Full system documentation (this file)
```

---

## 5. How Core Subsystems Work

### 5.1 Real-Time Telemetry & Digital Twin Engine

1. **Occupancy-Aware Streaming**: Both the built-in Node.js simulator (`telemetrySimulator.js`) and external MQTT hardware (`mqtt.js`) only stream vitals for incubators with `status === "active"` that currently hold an active admitted infant (`dischargedAt: null`). Empty or maintenance beds trigger `incubator:standby` events to prevent phantom readings.
2. **Autoregressive (AR-1) Physiology**: `NeonatePhysiology` models infant vital signs using diagnosis baselines (`respiratory_distress`, `meconium_aspiration`, `suspected_sepsis`, `prematurity`, `birth_asphyxia`, `congenital_heart_defect`, `jaundice`), Gaussian micro-variability, and circadian sleep/wake transitions (`deep_sleep`, `active_sleep`, `awake_calm`, `agitated_crying`).
3. **Hardware-in-the-Loop (HIL)**: Clinicians can adjust incubator target skin temperature, oxygen flow (`1.0–10.0 L/min`), and phototherapy from the UI (`POST /api/incubators/:id/control`). The twin physically responds over subsequent ticks (e.g., increasing O2 flow boosts target SpO2).
4. **Scenario Injection & Automatic Hardware Handoff**: Supervisors/clinicians can inject test pathologies (`bradycardia`, `tachycardia`, `hypoxia`, `hyperthermia`, `hypothermia`, `reset`) per bed or across `__all__` incubators via `POST /api/simulator/scenario`. If an external physical sensor or `simulator.py` publishes to HiveMQ for a bed, `recordExternalMqtt()` pauses the internal twin for that bed for 30 seconds so real hardware always takes precedence.

---

### 5.2 4-Tier Clinical Alert & Escalation Pipeline

Handled inside [`backend/src/services/alertEngine.js`](backend/src/services/alertEngine.js):

| Vital Parameter | Normal Range | Warning (`Clinical Notice`) | Critical (`High Priority`) |
| :--- | :--- | :--- | :--- |
| **Heart Rate** | `100 – 180 bpm` | `< 100` or `> 180 bpm` | `< 80` or `> 200 bpm` |
| **SpO2** | `≥ 94%` | `< 94%` | `< 90%` |
| **Core Temperature** | `36.0 – 37.8 °C` | `< 36.0` or `> 37.8 °C` | `< 35.5` or `> 38.5 °C` |

1. **Debouncing (`DEBOUNCE_COUNT = 2`)**: Requires 2 consecutive abnormal readings before firing, filtering transient single-sample glitches.
2. **Synchronous Cooldown Lock & Escalation Bypass**:
   * Locks per-`(device, vital, severity)` cooldown synchronously (`ALERT_COOLDOWN_SECONDS`, default `90s`) before any async calls so overlapping telemetry ticks cannot burst duplicate alerts.
   * If an existing unacknowledged alert escalates from `warning` → `critical`, the cooldown is bypassed immediately for instant priority dispatch.
3. **Clinician Resolution**: Looks up the admitted infant's `assignedDoctor` and `assignedNurse` (`name`, `phone`, `email`). If either is unset or lacks a phone, safely falls back to an approved ward/hospital doctor or nurse without overwriting existing email fallback contacts.
4. **Multi-Tier Broadcast**:
   * **Tier 1 (In-App)**: Saves `Alert` and `Notification` (`targetRole: "all"`), emits `notification:new` and `alert:new` over Socket.IO, and triggers dashboard banner updates + Web Audio API chimes.
   * **Tier 2 (Mobile Push)**: Sends FCM priority notification (`fcm.js`).
   * **Tier 3 (Autonomous AI + WhatsApp + Email)**: Evaluates the event via Gemini AI, formats concise SBAR advisories highlighting the **imbalanced vital + normal range**, dispatches simultaneously to Doctor & Nurse via WhatsApp, and automatically falls back to Email if WhatsApp delivery fails.
   * **Tier 4 (60s Escalation Daemon)**: Background monitor polls every 15s; any `critical` alert unacknowledged after `60s` is flagged `escalated: true`, emits `alert:escalated`, and notifies the Hospital In-Charge.

---

### 5.3 Autonomous Clinical AI Agent (Google Gemini)

Implemented in [`backend/src/services/geminiClinicalAgent.js`](backend/src/services/geminiClinicalAgent.js):

* **Model Cascade**: Prioritizes `process.env.GEMINI_MODEL` (`gemini-flash-lite-latest`), failing over automatically across `gemini-3.6-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, and `gemini-3.8-flash` with a `7.5s` per-model timeout.
* **Structured Output**: Requests strict JSON (`isCritical`, `isArtifact`, `confidence`, 1-sentence `impression`, 3 concise `doctorOrders`, 3 concise `nurseChecklist` items) persisted on `alert.aiAssessment` and pushed live to connected dashboards.
* **Concise SBAR Message Format**:
  * **Header**: `🩺 *NeoCare Clinical Advisory : Clinical Notice*` (or `High Priority`) / `🩺 *NeoCare Bedside Advisory : ...*`
  * **Body**: `Patient` & `Bed` → `Alert` → `*Imbalanced Vital:*` with unit & normal range → `Assessment` / `Orders` or `Immediate Actions` → Live bed telemetry deep-link
  * **Footer**: `NeoCare Neonatal Incubator Monitoring System`
* **Zero-Drop Deterministic Fallback**: If `GEMINI_API_KEY` is missing or all Gemini models fail/rate-limit, `generateDeterministicAdvisory()` produces clinical-grade orders and checklists immediately with zero dropped alarms.
* **Guardian Admission Agent**: On patient admission (`POST /api/patients`), generates an empathetic personalized WhatsApp welcome note containing assigned doctor/nurse names, hospital name, private portal URL, and unique `accessCode` PIN.

---

### 5.4 Automated WhatsApp & HTTPS Email Delivery

#### WhatsApp Provider Cascade ([`whatsappService.js`](backend/src/services/whatsappService.js))
* Normalizes international digits and converts 11-digit Bangladesh local mobile numbers (`01XXXXXXXXX` → `+8801XXXXXXXXX`).
* Staggers Doctor and Nurse calls by `350ms` to prevent gateway concurrency rejections.
* Tries configured gateways in cascade order instead of failing on the first error:
  1. Official **Meta WhatsApp Cloud API** (`v19.0`)
  2. **UltraMsg**
  3. **Green-API** (free developer tier supports up to 3 unique recipient chats/month)
  4. **CallMeBot**
  5. **Custom Webhook Gateway**
* If WhatsApp fails or no gateway succeeds, `alertEngine.js` invokes `sendClinicalAlertEmail()` as backup.

#### Unified HTTPS + SMTP Email Relay ([`emailService.js`](backend/src/services/emailService.js))
* Cloud hosts like **Render Free Tier block outbound SMTP ports (`25`, `465`, `587`)**. To guarantee reliable email delivery in production and local dev, `dispatchEmail()` tries **HTTPS Port `443` APIs first**:
  1. **Brevo HTTP API** (`BREVO_API_KEY`)
  2. **Resend HTTP API** (`RESEND_API_KEY`)
  3. **Google Apps Script HTTPS Relay** (`EMAIL_WEBHOOK_URL` — sends directly from your Gmail via `MailApp.sendEmail`)
  4. **Nodemailer SMTP** (`SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS`) for local development or paid servers
  5. **Ethereal** test account fallback when unconfigured in dev

---

### 5.5 Authentication, RBAC & Account Lifecycle

| Role | Portal | Registration & Approval Flow | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **`system_admin`** | `/admin/login` | Pre-seeded platform directorate (`admin.neocare@gmail.com`) | Approves or deletes `hospital_admin` accounts; creates/edits/deletes hospitals; views global overview; dispatches review requests & global announcements |
| **`hospital_admin`** | `/login` (`Hospital In-Charge`) | Signs up with hospital details → verifies email → approved by `system_admin` (**receives approval email**) | Creates NICU wards & incubators; adds/edits/deletes/approves doctors & nurses; approves patient discharges; notifies clinical team |
| **`doctor`** | `/login` (`Doctor / Nurse`) | Either added directly by Hospital In-Charge (welcome email, initial pass = License No.) OR self-registers → approved by `hospital_admin` (**receives approval email**) | Live telemetry & HIL controls; admits/edits/discharges patients; clinical notes; acknowledges alerts; requests discharges |
| **`nurse`** | `/login` (`Doctor / Nurse`) | Same onboarding as Doctor; first login prompts permanent password setup (`FirstTimePasswordModal`) | Live telemetry & HIL controls; admits/edits patients; clinical notes; acknowledges alerts |
| **`patient`** (Guardian) | `/login` (`Parent / Guardian`) or `/patient/access` | Created automatically upon infant admission (`Access Code` + Magic Link sent via WhatsApp/SMS) | Read-only live portal of their admitted infant's vitals, alerts & clinical timeline |

**Security Guards**:
* `verifyToken.js` validates the JWT signature and **re-queries MongoDB on every request** so deleted or unapproved accounts lose access immediately.
* `scopeQuery.js` & `requireHospitalAssignment.js` isolate tenant data strictly by `hospitalId` (except `system_admin`).
* **Forgot Password via Email**: `POST /api/auth/forgot-password` generates a random token, stores its **SHA-256 hash** (`1h` expiry), emails `${frontendUrl}/reset-password?token=...`, and `POST /api/auth/reset-password` updates the `bcryptjs` password hash across both Web and Desktop apps.

---

## 6. Database Schema (MongoDB Atlas)

Located in [`backend/src/models/`](backend/src/models):

| Collection / Model | Key Fields & Relationships |
| :--- | :--- |
| **`Hospital`** (`Hospital.js`) | `name`, `address` |
| **`Ward`** (`Ward.js`) | `name`, `hospitalId` |
| **`Incubator`** (`Incubator.js`) | `label`, `deviceTopicId` (unique topic key), `hospitalId`, `wardId`, `status` (`active` / `maintenance` / `offline`), `controlSettings` (`targetTemp`, `oxygenFlow`, `phototherapy`) |
| **`User`** (`User.js`) | `name`, `email` (unique), `passwordHash`, `phone`, `licenseNumber`, `role`, `hospitalId`, `wardId`, `patientId`, `isEmailVerified`, `isApproved`, `mustChangePassword`, `verificationToken`, `resetPasswordToken`, `fcmToken` |
| **`Patient`** (`Patient.js`) | `name`, `biologicalSex`, `dateOfBirth`, `gestationalAgeWeeks`, `birthWeightGrams`, `bloodType`, `primarySyndrome`, `guardianName`, `guardianPhone`, `guardianNationalId`, `accessCode`, `incubatorId`, `wardId`, `hospitalId`, `assignedDoctor`, `assignedNurse`, `admittedAt`, `dischargedAt` |
| **`Vital`** (`Vital.js`) | `device_id`, `patientId`, `incubatorId`, `wardId`, `hospitalId`, `heart_rate`, `spo2`, `temperature`, `air_temp`, `humidity`, `heater_power`, `fan_speed`, `oxygen_flow`, `behavior`, `condition`, `timestamp` |
| **`Alert`** (`Alert.js`) | `device_id`, `type`, `value`, `severity` (`warning` / `critical`), `condition`, `patientName`, `incubatorLabel`, `assignedDoctorName/Phone`, `dutyNurseName/Phone`, `aiAssessment` (`analyzed`, `model`, `isArtifact`, `clinicalImpression`, `confidence`, `suggestedOrders`), `acknowledged`, `escalated`, `teamNotifiedAt` |
| **`Notification`** (`Notification.js`) | `targetRole`, `targetUserId`, `hospitalId`, `type` (`vital_alert`, `alert_escalation`, `review_request`, `discharge_request`, `new_hospital_admin`), `status`, `isRead`, `metadata` |
| **`PatientNote`** (`PatientNote.js`) | `patientId`, `authorId`, `authorRole`, `note`, `createdAt` |
| **`Announcement`** (`Announcement.js`) | `title`, `message`, `priority`, `hospitalId` (`null` = platform-wide), `isActive` |

---

## 7. REST API & Socket.IO Event Reference

### REST API Endpoints (`/api/*`)

| Prefix | Endpoints |
| :--- | :--- |
| **`/health`, `/api/version`** | `GET /health`, `GET /api/version` |
| **`/api/auth`** | `POST /register-hospital-admin`, `POST /register-staff`, `GET /verify-email`, `POST /login`, `POST /forgot-password`, `POST /reset-password`, `POST /magic-access`, `POST /first-time-password`, `GET /pending-approvals`, `POST /approve-user/:userId`, `DELETE /reject-user/:userId` |
| **`/api/hospitals`** | `GET /public`, `POST /`, `GET /`, `PATCH /:id`, `PUT /:id`, `DELETE /:id` |
| **`/api/wards`** | `POST /`, `GET /`, `PATCH /:id`, `PUT /:id`, `DELETE /:id` |
| **`/api/incubators`** | `GET /active-simulation-devices` (`X-Simulator-Key`), `POST /:id/control`, `POST /:id/toggle-status`, `POST /`, `GET /`, `PATCH /:id`, `PUT /:id`, `DELETE /:id` |
| **`/api/patients`** | `POST /`, `GET /`, `GET /:id`, `PUT /:id`, `PATCH /:id`, `DELETE /:id`, `PATCH /:id/discharge`, `POST /:id/notes`, `GET /:id/notes`, `DELETE /:id/notes/:noteId` |
| **`/api/users`** | `GET /me`, `PATCH /me`, `GET /`, `PATCH /:id/assign`, `PUT /:id`, `PATCH /:id`, `DELETE /:id` |
| **`/api/vitals`** | `GET /devices`, `GET /patient/:patientId`, `GET /patient/:patientId/stats`, `GET /:deviceId/latest`, `GET /:deviceId/stats`, `GET /:deviceId` |
| **`/api/alerts`** | `GET /`, `PATCH /:id/acknowledge`, `POST /:id/notify-team` |
| **`/api/notifications`** | `GET /`, `POST /review-request`, `PATCH /:id/accept`, `POST /:id/reject`, `POST /discharge-request`, `PATCH /:id/accept-discharge`, `POST /:id/reject-discharge`, `PATCH /:id/read`, `PATCH /read-all`, `DELETE /:id` |
| **`/api/announcements`** | `GET /active`, `GET /`, `POST /`, `PUT /:id`, `PATCH /:id/toggle`, `DELETE /:id` |
| **`/api/simulator`** | `GET /status`, `POST /toggle`, `POST /scenario` |
| **`/api/stats`** | `GET /public`, `GET /overview` |

### Socket.IO Events

| Direction | Event Name | Payload / Purpose |
| :--- | :--- | :--- |
| **Server → Client** | `vitals:update` | Live physiological & chamber telemetry per incubator |
| **Server → Client** | `incubator:standby` | Signals empty/maintenance bed to clear stale vital caches |
| **Server → Client** | `device:status` | Online/offline status from MQTT LWT |
| **Server → Client** | `alert:new` | New or updated clinical alert (plus AI assessment refresh) |
| **Server → Client** | `alert:escalated` | Escalated critical alert unattended `> 60s` |
| **Server → Client** | `notification:new` | Notification Bell updates scoped by role, user, or hospital |
| **Server → Client** | `data:change` & `<entity>:change` | Live entity sync (`user`, `patient`, `ward`, `incubator`, `hospital`, `alert`, `announcement`) |

---

## 8. Environment Variables Reference

### Backend (`backend/.env` & Render Environment Variables)

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | Optional | Server port (defaults to `5000`) |
| `MONGO_URI` | **Yes** | MongoDB Atlas connection string |
| `JWT_SECRET` | **Yes** | Secret key for signing 7-day JWTs |
| `FRONTEND_URL` | **Yes** | Public frontend origin (`https://neocaretelemetry.netlify.app`) used in emails & advisory telemetry links |
| `HIVEMQ_HOST`, `HIVEMQ_PORT`, `HIVEMQ_USERNAME`, `HIVEMQ_PASSWORD` | For MQTT | HiveMQ Cloud TLS cluster credentials (`8883`) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Recommended | Google Gemini API key & primary model (`gemini-flash-lite-latest`) |
| `GREEN_API_HOST`, `GREEN_API_ID_INSTANCE`, `GREEN_API_API_TOKEN_INSTANCE` | WhatsApp | Green-API instance credentials |
| `WHATSAPP_CLOUD_API_ACCESS_TOKEN`, `WHATSAPP_CLOUD_API_PHONE_NUMBER_ID` | Alt WhatsApp | Official Meta WhatsApp Cloud API credentials |
| `ULTRAMSG_INSTANCE_ID`, `ULTRAMSG_TOKEN`, `CALLMEBOT_API_KEY`, `WHATSAPP_GATEWAY_URL` | Alt WhatsApp | Fallback WhatsApp / SMS webhooks |
| `EMAIL_WEBHOOK_URL` *(or `BREVO_API_KEY` / `RESEND_API_KEY`)* | **Yes on Render** | HTTPS Port-443 email relay (e.g., Google Apps Script Web App) to bypass Render Free Tier SMTP blocking |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Local / Paid Host | Standard SMTP credentials (e.g., `smtp.gmail.com:587` with App Password) |
| `SIMULATOR_API_KEY` | For `simulator.py` | Service key validated by `requireSimulatorKey` |
| `FCM_SERVER_KEY` | Optional | Firebase Cloud Messaging key for mobile push alerts |
| `ALERT_COOLDOWN_SECONDS` | Optional | Per-vital severity alert throttle (default `90`) |

### Web Dashboard (`web-dashboard/.env`), Simulator (`simulator/.env`) & Mobile (`mobile-app/.env`)
* **Web Dashboard**: `VITE_API_URL`, `VITE_SOCKET_URL` (auto-defaults to `https://neocare-backend-saqj.onrender.com` in production & Electron).
* **Python Simulator**: `HIVEMQ_HOST`, `HIVEMQ_PORT`, `HIVEMQ_USERNAME`, `HIVEMQ_PASSWORD`, `BACKEND_API_URL`, `SIMULATOR_API_KEY`.
* **Mobile App**: Backend API & Socket base URL matching your local or Render server.

---

## 9. Installation, Development & Building the `.exe`

### 1. Run Backend Locally
```powershell
cd backend
npm install
npm run dev        # Development with nodemon (port 5000)
# or: npm start    # Production server
```

### 2. Run Web Dashboard (Browser) Locally
```powershell
cd web-dashboard
npm install
npm run dev        # Vite dev server on http://localhost:5173
```

### 3. Build Production Web Bundle (`dist/`)
```powershell
cd web-dashboard
npm run build
```

### 4. Build Standalone Windows Desktop Installer (`.exe`)
Run inside `web-dashboard/`:
```powershell
cd web-dashboard
npm run electron:build
```
Outputs the NSIS x64 Windows installer at `web-dashboard/release/NeoCare Setup 1.0.0.exe` and the unpacked executable at `web-dashboard/release/win-unpacked/NeoCare.exe`.

### 5. Optional: Run External Python Hardware Simulator
```powershell
cd simulator
pip install -r requirements.txt
python simulator.py
```

### 6. Run Mobile App (Expo)
```powershell
cd mobile-app
npm install
npx expo start
```

---

> **Academic & Clinical Notice**: This project demonstrates full-stack IoT architecture, clinical AI decision support, and real-time multi-channel alerting for simulated neonatal vital signs. Validate with certified medical hardware and hospital compliance protocols before any clinical deployment.
