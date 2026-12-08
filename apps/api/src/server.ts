import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";

dotenv.config();

const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.WEB_ORIGIN || "http://localhost:3201"
}));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    service: "peoplecore-api",
    status: "healthy"
  });
});

const port = Number(process.env.API_PORT || 4201);

if (require.main === module) {
  app.listen(port, "0.0.0.0", () => {
    console.log(`PeopleCore API running on port ${port}`);
  });
}

export default app;
