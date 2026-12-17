const express = require("express");

const authenticateUser = require("../middleware/authMiddleware");
const requireTenant = require("../middleware/tenantMiddleware");

const authorizeOrganizationRoles = require("../middleware/authorizeOrganizationRoles");

const {
  createOrganization,
  getMyOrganizations,
  getOrganizationDetails,
  getOrganizationMembers,
  updateMembershipStatus,
} = require("../controllers/organizationController");

const {
    getMyInvitations,
    getOrganizationInvitations,
    cancelInvitation
} = require("../controllers/invitationController");

const {
  createCourse,
  getCourses,
  getCourseDetails,
  updateCourse,
  updateCourseStatus,
} = require("../controllers/courseController");

const {
  createBatch,
  getBatches,
  getBatchDetails,
  updateBatch,
  updateBatchStatus,
} = require("../controllers/batchController");

const {
  createEnrollment,
  getEnrollments,
  updateEnrollmentStatus,
} = require("../controllers/enrollmentController");

const {
  getParentStudentLinks,
  getMyChildren,
} = require("../controllers/parentStudentLinkController");

const {
  createClassSession,
  getClassSessions,
  getClassSessionDetails,
} = require("../controllers/classSessionController");

const {
    requireAttendanceBatch,
    markAttendance,
    finalizeAttendance,
} = require("../controllers/attendanceController");

const {
    getMyAttendance,
    getChildAttendance,
} = require("../controllers/attendanceReportController");

const {
    createAssignment,
    getAssignments,
    getAssignmentDetails,
    updateAssignment,
    publishAssignment,
} = require("../controllers/assignmentController");

const {
    getMyAssignments,
    getMyAssignmentDetails,
    createSubmission,
} = require("../controllers/submissionController");

const {
    getSubmissions,
    getSubmissionDetails,
    gradeSubmission,
} = require("../controllers/gradeController");

const {
    getMyAcademicProgress,
    getChildAcademicProgress,
} = require("../controllers/academicProgressController");

const {
    createExamination,
    getExaminations,
    getExaminationDetails,
    updateExamination,
    scheduleExamination,
} = require("../controllers/examinationController");

const {
    getExamPaperMarks,
    recordExamPaperMarks,
} = require("../controllers/examMarksController");

const {
    publishExamResults,
} = require("../controllers/examResultController");

const {
    getMyExaminations,
    getMyExamResult,
    getChildExaminations,
    getChildExamResult,
} = require("../controllers/examReportController");

const {
    createFeeStructure,
    getFeeStructures,
    getFeeStructureDetails,
    updateFeeStructure,
    updateFeeStructureStatus,
} = require("../controllers/feeStructureController");

const {
    issueInvoice,
    getInvoices,
    getInvoiceDetails,
    configureInvoiceTerms
} = require("../controllers/invoiceController");

const {
    recordPayment,
    getPayments
} = require("../controllers/paymentController");

const {
    getPaymentSchedule,
    getPaymentReceipt
} = require("../controllers/paymentReportController");

const {
    getMyFinances,
    getMyInvoice,
    getMyReceipt,
    getChildFinances,
    getChildInvoice,
    getChildReceipt
} = require("../controllers/studentFinanceController");

const {
    getFinanceAnalytics
} = require("../controllers/adminFinanceController");

const {
    getInstituteProfile,
    updateInstituteProfile,
    getTeachingProfile,
    updateTeachingProfile
} = require("../controllers/instituteProfileController");

const {
    requireTrustedOrigin
} = require("../middleware/requireTrustedOrigin");

const {
    createRoleInvitation,
    acceptRoleInvitation
} = require("../controllers/roleInvitationController");

const {
    getMyTeachingBatches,
    getMyTeachingAssignments,
    getMyTeachingExaminations
} = require("../controllers/tutorTeachingController");

const {
    guardianRequestLimit,
    createGuardianRequest,
    listGuardianRequests,
    decideGuardianRequest,
    blockDirectGuardianLink,
    revokeGuardianLink
} = require("../controllers/guardianRequestController");

const router = express.Router();

// Create organization
router.post("/", authenticateUser, createOrganization);

// List user's organizations
router.get("/", authenticateUser, getMyOrganizations);

// Invitation inbox — Static route first
router.get("/invitations", authenticateUser, getMyInvitations);

router.post(
    "/invitations/:invitationId/accept",
    requireTrustedOrigin,
    authenticateUser,
    acceptRoleInvitation
);

// Organization details — Dynamic route
router.get(
  "/:organizationId",
  authenticateUser,
  requireTenant,
  getOrganizationDetails,
);

// List organization members
router.get(
  "/:organizationId/members",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getOrganizationMembers,
);

// Create invitation
router.post(
    "/:organizationId/invitations",
    requireTrustedOrigin,
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    createRoleInvitation
);

router.get(
  "/:organizationId/invitations",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getOrganizationInvitations,
);

router.post(
  "/:organizationId/invitations/:invitationId/cancel",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  cancelInvitation,
);

router.patch(
  "/:organizationId/members/:membershipId/status",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateMembershipStatus,
);

// Create course — Administrator only
router.post(
  "/:organizationId/courses",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  createCourse,
);

// List active course catalog
router.get(
  "/:organizationId/courses",
  authenticateUser,
  requireTenant,
  getCourses,
);

// Retrieve course details
router.get(
  "/:organizationId/courses/:courseId",
  authenticateUser,
  requireTenant,
  getCourseDetails,
);

// Update course details — Admin only
router.patch(
  "/:organizationId/courses/:courseId",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateCourse,
);

// Archive or restore course — Admin only
router.patch(
  "/:organizationId/courses/:courseId/status",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateCourseStatus,
);

// Create batch — Administrator only
router.post(
  "/:organizationId/batches",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  createBatch,
);

// List batches — Administrator only
router.get(
  "/:organizationId/batches",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getBatches,
);

// Retrieve batch details — Admin only
router.get(
  "/:organizationId/batches/:batchId",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getBatchDetails,
);

// Update batch details — Admin only
router.patch(
  "/:organizationId/batches/:batchId",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateBatch,
);

// Archive or restore batch — Admin only
router.patch(
  "/:organizationId/batches/:batchId/status",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateBatchStatus,
);

// Enroll a student
router.post(
  "/:organizationId/batches/:batchId/enrollments",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  createEnrollment,
);

// Retrieve batch enrollments
router.get(
  "/:organizationId/batches/:batchId/enrollments",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getEnrollments,
);

// Withdraw or reactivate enrollment
router.patch(
  "/:organizationId/batches/:batchId/enrollments/:enrollmentId/status",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  updateEnrollmentStatus,
);

// Retired direct guardian link creation
router.post(
  "/:organizationId/parent-student-links",
  requireTrustedOrigin,
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  blockDirectGuardianLink,
);

// List organization relationships
router.get(
  "/:organizationId/parent-student-links",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  getParentStudentLinks,
);

// Revoke existing relationship; restoration requires a new approved request
router.patch(
  "/:organizationId/parent-student-links/:linkId/status",
  requireTrustedOrigin,
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  revokeGuardianLink,
);

// Parent retrieves their own linked children
router.get(
  "/:organizationId/my-children",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("parent"),
  getMyChildren,
);

// Create class session — Admin only
router.post(
  "/:organizationId/batches/:batchId/sessions",
  authenticateUser,
  requireTenant,
  authorizeOrganizationRoles("admin"),
  createClassSession,
);

// List monthly class sessions
router.get(
    "/:organizationId/batches/:batchId/sessions",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    requireAttendanceBatch,
    getClassSessions
);

// Retrieve individual session
router.get(
    "/:organizationId/batches/:batchId/sessions/:sessionId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    requireAttendanceBatch,
    getClassSessionDetails
);

// Mark or update attendance
router.patch(
    "/:organizationId/batches/:batchId/sessions/:sessionId/attendance",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    markAttendance
);

// Finalize attendance
router.post(
    "/:organizationId/batches/:batchId/sessions/:sessionId/finalize",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    finalizeAttendance
);


// Student's own monthly attendance
router.get(
    "/:organizationId/my-attendance",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyAttendance
);

// Parent's linked child attendance
router.get(
    "/:organizationId/my-children/:studentMembershipId/attendance",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildAttendance
);


// Create assignment draft
router.post(
    "/:organizationId/batches/:batchId/assignments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    createAssignment
);

// List assignments
router.get(
    "/:organizationId/batches/:batchId/assignments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getAssignments
);

// Retrieve assignment details
router.get(
    "/:organizationId/batches/:batchId/assignments/:assignmentId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getAssignmentDetails
);

// Update assignment draft
router.patch(
    "/:organizationId/batches/:batchId/assignments/:assignmentId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateAssignment
);

// Publish assignment
router.post(
    "/:organizationId/batches/:batchId/assignments/:assignmentId/publish",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    publishAssignment
);


// Student's published assignments
router.get(
    "/:organizationId/my-assignments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyAssignments
);

// Student's assignment details
router.get(
    "/:organizationId/my-assignments/:assignmentId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyAssignmentDetails
);

// Submit assignment
router.post(
    "/:organizationId/my-assignments/:assignmentId/submission",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    createSubmission
);


// List assignment submissions
router.get(
    "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    getSubmissions
);


// Retrieve individual submission
router.get(
    "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions/:submissionId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    getSubmissionDetails
);


// Evaluate submission
router.patch(
    "/:organizationId/batches/:batchId/assignments/:assignmentId/submissions/:submissionId/grade",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    gradeSubmission
);


// Student's own academic progress

router.get(
    "/:organizationId/my-academic-progress",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyAcademicProgress
);


// Parent's linked-child academic progress

router.get(
    "/:organizationId/my-children/:studentMembershipId/academic-progress",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildAcademicProgress
);

// Create examination draft

router.post(
    "/:organizationId/batches/:batchId/examinations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    createExamination
);


// List examinations

router.get(
    "/:organizationId/batches/:batchId/examinations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getExaminations
);


// Retrieve examination details

router.get(
    "/:organizationId/batches/:batchId/examinations/:examinationId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getExaminationDetails
);


// Edit draft examination

router.patch(
    "/:organizationId/batches/:batchId/examinations/:examinationId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateExamination
);


// Schedule examination

router.post(
    "/:organizationId/batches/:batchId/examinations/:examinationId/schedule",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    scheduleExamination
);

// Retrieve examination paper marks

router.get(
    "/:organizationId/batches/:batchId/examinations/:examinationId/papers/:paperId/marks",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    getExamPaperMarks
);


// Record or correct examination paper marks

router.patch(
    "/:organizationId/batches/:batchId/examinations/:examinationId/papers/:paperId/marks",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin", "tutor"),
    recordExamPaperMarks
);

// Finalize and publish examination results

router.post(
    "/:organizationId/batches/:batchId/examinations/:examinationId/publish-results",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    publishExamResults
);


// Student examination timetable

router.get(
    "/:organizationId/my-examinations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyExaminations
);


// Student examination report card

router.get(
    "/:organizationId/my-examinations/:examinationId/result",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyExamResult
);


// Parent linked-child examination timetable

router.get(
    "/:organizationId/my-children/:studentMembershipId/examinations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildExaminations
);


// Parent linked-child examination report card

router.get(
    "/:organizationId/my-children/:studentMembershipId/examinations/:examinationId/result",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildExamResult
);


// Create fee structure

router.post(
    "/:organizationId/batches/:batchId/fee-structures",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    createFeeStructure
);

// List fee structures

router.get(
    "/:organizationId/batches/:batchId/fee-structures",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getFeeStructures
);

// Retrieve fee structure details

router.get(
    "/:organizationId/batches/:batchId/fee-structures/:feeStructureId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getFeeStructureDetails
);

// Edit draft fee structure

router.patch(
    "/:organizationId/batches/:batchId/fee-structures/:feeStructureId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateFeeStructure
);

// Activate or archive fee structure

router.patch(
    "/:organizationId/batches/:batchId/fee-structures/:feeStructureId/status",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateFeeStructureStatus
);

// Issue student invoice

router.post(
    "/:organizationId/batches/:batchId/invoices",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    issueInvoice
);


// Retrieve batch invoices

router.get(
    "/:organizationId/batches/:batchId/invoices",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getInvoices
);


// Retrieve individual invoice

router.get(
    "/:organizationId/batches/:batchId/invoices/:invoiceId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getInvoiceDetails
);

// Configure invoice discount and installment terms

router.patch(
    "/:organizationId/batches/:batchId/invoices/:invoiceId/terms",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    configureInvoiceTerms
);

// Record invoice payment

router.post(
    "/:organizationId/batches/:batchId/invoices/:invoiceId/payments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    recordPayment
);


// Retrieve invoice payment history

router.get(
    "/:organizationId/batches/:batchId/invoices/:invoiceId/payments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getPayments
);

// Retrieve invoice installment schedule

router.get(
    "/:organizationId/batches/:batchId/invoices/:invoiceId/payment-schedule",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getPaymentSchedule
);


// Retrieve individual payment receipt

router.get(
    "/:organizationId/batches/:batchId/invoices/:invoiceId/payments/:paymentId/receipt",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getPaymentReceipt
);


// STUDENT FINANCIAL ROUTES

// Retrieve own financial dashboard

router.get(
    "/:organizationId/my-finances",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyFinances
);


// Retrieve own invoice and payment history

router.get(
    "/:organizationId/my-finances/invoices/:invoiceId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyInvoice
);


// Retrieve own payment receipt

router.get(
    "/:organizationId/my-finances/invoices/:invoiceId/payments/:paymentId/receipt",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("student"),
    getMyReceipt
);


// PARENT FINANCIAL ROUTES

// Retrieve linked child's financial dashboard

router.get(
    "/:organizationId/my-children/:studentMembershipId/finances",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildFinances
);


// Retrieve linked child's invoice and payment history

router.get(
    "/:organizationId/my-children/:studentMembershipId/finances/invoices/:invoiceId",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildInvoice
);


// Retrieve linked child's payment receipt

router.get(
    "/:organizationId/my-children/:studentMembershipId/finances/invoices/:invoiceId/payments/:paymentId/receipt",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    getChildReceipt
);

// Administrator financial analytics

router.get(
    "/:organizationId/finance-analytics",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getFinanceAnalytics
);

// Retrieve institute profile.

router.get(
    "/:organizationId/institute-profile",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getInstituteProfile
);


// Update institute profile.

router.patch(
    "/:organizationId/institute-profile",
    requireTrustedOrigin,
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateInstituteProfile
);

// Tutor assigned batches

router.get(
    "/:organizationId/my-teaching-batches",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("tutor"),
    getMyTeachingBatches
);


// Tutor assignments

router.get(
    "/:organizationId/my-teaching-batches/:batchId/assignments",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("tutor"),
    getMyTeachingAssignments
);


// Tutor examinations

router.get(
    "/:organizationId/my-teaching-batches/:batchId/examinations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("tutor"),
    getMyTeachingExaminations
);

// Guardian requests: parent initiates, student confirms, independent admin approves.
router.get(
    "/:organizationId/guardian-requests",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent", "student", "admin"),
    listGuardianRequests
);

router.post(
    "/:organizationId/guardian-requests",
    requireTrustedOrigin,
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent"),
    guardianRequestLimit,
    createGuardianRequest
);

router.patch(
    "/:organizationId/guardian-requests/:requestId/decision",
    requireTrustedOrigin,
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("parent", "student", "admin"),
    guardianRequestLimit,
    decideGuardianRequest
);

// Independent teaching workspace profile — owner/administrator only.
router.get(
    "/:organizationId/teaching-profile",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getTeachingProfile
);

router.patch(
    "/:organizationId/teaching-profile",
    requireTrustedOrigin,
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateTeachingProfile
);

// Session 172: authenticate and resolve tenant before entering child routes.
router.use("/:organizationId/notifications", authenticateUser, requireTenant,
    require("./notificationRoutes"));

module.exports = router;
