import express from "express";
import dotenv from "dotenv";
import bodyParser from "body-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import dashboardRoutes from "./routes/dashboardRoutes";
import productRoutes from "./routes/productRoutes";
import categoryRoutes from "./routes/categoryRoutes";
import salesReturnRoutes from "./routes/salesReturnRoutes";
import purchaseReturnRoutes from "./routes/purchaseReturnRoutes";
import exchangeRoutes from "./routes/exchangeRoutes";
import serviceRoutes from "./routes/serviceRoutes";
import salesRoutes from "./routes/salesRoutes";
import customerRoutes from "./routes/customerRoutes";
import purchaseRoutes from "./routes/purchaseRoutes";
import authRoutes from "./routes/authRoutes";
import posRoutes from "./routes/posRoutes";
import supplierRoutes from "./routes/supplierRoutes";
import userRoutes from "./routes/userRoutes";
import permissionRoutes from "./routes/permissionRoutes";
import expenseRoutes from "./routes/expenseRoutes";
import { PrismaClient } from "../generated/prisma";

// CONFIGURATIONS
dotenv.config();
const app = express();
const prisma = new PrismaClient();
app.use(express.json({ limit: "1mb" }));
app.use(helmet());
app.use(helmet.crossOriginResourcePolicy({ policy: "cross-origin" }));
app.use(morgan("common"));
app.use(bodyParser.json({ limit: "1mb" }));
app.use(bodyParser.urlencoded({ extended: false }));
const allowedOrigins = (
  process.env.CORS_ORIGINS ||
  "http://localhost:3000,https://fit-uzbea-frontend.vercel.app,https://fit.uzbea.com"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      // Reject without throwing — a thrown Error can surface as 500
      callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

// ROUTES
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/product", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/salesreturn", salesReturnRoutes);
app.use("/api/purchasereturn", purchaseReturnRoutes);
app.use("/api/exchange", exchangeRoutes);
app.use("/api/service", serviceRoutes);
app.use("/api/sale", salesRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/purchase", purchaseRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/pos", posRoutes);
app.use("/api/supplier", supplierRoutes);
app.use("/api/users", userRoutes);
app.use("/api/permission", permissionRoutes);
app.use("/api/expenses", expenseRoutes);
app.get("/api/expense-categories", (req, res, next) => {
  // Alias expected by some clients / audits
  req.url = "/categories";
  expenseRoutes(req, res, next);
});

// Health check endpoints
app.get("/", (_req, res) => {
  res.json({ ok: true, service: "fit-uzbea-api" });
});

app.get("/api/health", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      ok: true,
      db: "up",
      time: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Health check DB failure:", error);
    res.status(503).json({
      ok: false,
      db: "down",
      time: new Date().toISOString(),
    });
  }
});

// Local server (skipped on Vercel serverless)
if (!process.env.VERCEL) {
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || "0.0.0.0";
  app.listen(port, host, () => {
    console.log(`Server running on http://${host}:${port}`);
  });
}

// Export the Express app for Vercel serverless functions
export default app;
