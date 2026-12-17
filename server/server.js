const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
require("dotenv").config();

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const testRoutes = require("./routes/testRoutes");
const { clientOrigin } = require("./middleware/requireTrustedOrigin");
const organizationRoutes = require("./routes/organizationRoutes");

const Organization = require("./models/Organization");
const Membership = require("./models/Membership");

const Invitation = require("./models/Invitation");

const Course = require("./models/Course");

const Batch = require("./models/Batch");

const Enrollment = require("./models/Enrollment");

const ParentStudentLink = require("./models/ParentStudentLink");

const ClassSession = require("./models/ClassSession");

const Assignment = require("./models/Assignment");

const Submission = require("./models/Submission");

const Examination = require("./models/Examination");

const ExamPaperResult = require("./models/ExamPaperResult");

const FeeStructure = require("./models/FeeStructure");

const Invoice = require("./models/Invoice");

const Payment = require("./models/Payment");

const GuardianRequest = require("./models/GuardianRequest");

// Initialize Express application FIRST
const app = express();

// Security middleware
app.use(helmet());

// CORS configuration
app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  }),
);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Request logging
app.use(morgan("dev"));

// Welcome route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to TutorSphere API!",
    version: "1.0.0",
  });
});

// Health check route
app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "TutorSphere server is healthy",
    database: "Connected",
    timestamp: new Date().toISOString(),
  });
});

// Authentication routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/test", testRoutes);
app.use("/api/v1/organizations", organizationRoutes);

// Start server after database connection
const startServer = async () => {
  try {
    await connectDB();
    await Organization.init();
    await Membership.init();
    await Invitation.init();
    await Course.init();
    await Batch.init();
    await Enrollment.init();
    await ParentStudentLink.init();
    await ClassSession.init();
    await Assignment.init();
    await Submission.init();
    await Examination.init();
    await ExamPaperResult.init();
    await FeeStructure.init();
    await Invoice.init();
    await Payment.init();
        // Session 172: indexes must exist before notification requests.
        await require("./models/Notification").init();
        await require("./models/NotificationPreference").init();
        await require("./models/Announcement").init();
    await GuardianRequest.init();
    await GuardianRequest.createIndexes();

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, () => {
      console.log(`TutorSphere API running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start TutorSphere server:", error.message);
    process.exit(1);
  }
};

startServer();
