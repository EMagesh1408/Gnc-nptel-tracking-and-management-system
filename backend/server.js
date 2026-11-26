require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const { validateEnv } = require("./config/env");
const connectDB = require("./config/db");
const { sanitizeRequest, apiLimiter } = require("./middleware/security");

const env = validateEnv(); // stops here with a clear message if .env is unsafe or incomplete

const authRoutes = require("./routes/authRoutes");
const studentRoutes = require("./routes/studentRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const userRoutes = require("./routes/userRoutes");
const sessionRoutes = require("./routes/sessionRoutes");
const hierarchyRoutes = require("./routes/hierarchyRoutes");
const gradeRoutes = require("./routes/gradeRoutes");
const { migrateUsers } = require("./utils/migrate");

const app = express();
app.disable("x-powered-by");
if (env.trustProxy) app.set("trust proxy", env.trustProxy);

// Security headers (no sniffing, no framing, strict transport, ...). The API is only read through CORS-checked
// requests from the website, so the cross-origin resource policy is relaxed to let that website read the responses.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(
  cors({
    // Only the website listed in CLIENT_ORIGIN may call this API from a browser.
    origin: (origin, cb) => cb(null, !origin || env.origins.includes(origin)),
    methods: ["GET", "POST", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    exposedHeaders: ["Content-Disposition"],
    maxAge: 600,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(sanitizeRequest);

// Certificate files are NOT public: they are only available through the signed-in route
// GET /api/students/:id/records/:recordId/certificate (see routes/studentRoutes.js).

// Used by Render's health check and by anyone who wants to know the server is awake.
app.get("/api/health", (req, res) => {
  const db = mongoose.connection.readyState === 1;
  res.status(db ? 200 : 503).json({ status: db ? "ok" : "starting", database: db ? "connected" : "not connected" });
});

app.use("/api", apiLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/hierarchy", hierarchyRoutes);
app.use("/api/grades", gradeRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/analytics", analyticsRoutes);

app.use((req, res) => res.status(404).json({ message: "Not found" }));

// Fallback error handler -- details go to the server log, never to the visitor.
app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") return res.status(413).json({ message: "That request is too large" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid request" });
  console.error(err);
  res.status(500).json({ message: "Unexpected server error" });
});

process.on("unhandledRejection", (reason) => console.error("Unhandled rejection:", reason));

connectDB()
  .then(migrateUsers)
  .then(() => {
    const server = app.listen(env.port, "0.0.0.0", () => console.log(`NPTEL backend running on port ${env.port}`));
    // Render's proxy keeps connections open for 60 s; Node must keep them open longer or visitors see random 502 errors.
    server.keepAliveTimeout = 65 * 1000;
    server.headersTimeout = 66 * 1000;

    // Render sends SIGTERM on every redeploy: finish the requests in progress, then close the database cleanly.
    const shutdown = (signal) => {
      console.log(`${signal} received: shutting down`);
      server.close(async () => {
        await mongoose.connection.close().catch(() => {});
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 10000).unref();
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  })
  .catch((err) => {
    console.error("Could not start the server:", err);
    process.exit(1);
  });
