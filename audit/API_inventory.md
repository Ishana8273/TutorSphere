# Recorded API contract — Session 168

Organization routes: exact archived Session 154 declarations. Auth routes: consolidated requirements from historical integration notes, not a recovered current auth router. Prefix `/api/v1/organizations` or `/api/v1/auth` respectively.

## organizationRoutes

| Method | Relative path | Handler | Authorization | Additional guards |
|---|---|---|---|---|
| POST | `/` | `createOrganization` | authenticated | — |
| GET | `/` | `getMyOrganizations` | authenticated | — |
| GET | `/invitations` | `getMyInvitations` | authenticated | — |
| POST | `/invitations/:invitationId/accept` | `acceptRoleInvitation` | authenticated | Origin |
| GET | `/:organizationId` | `getOrganizationDetails` | active tenant member | — |
| GET | `/:organizationId/members` | `getOrganizationMembers` | admin | — |
| POST | `/:organizationId/invitations` | `createRoleInvitation` | admin | Origin |
| GET | `/:organizationId/invitations` | `getOrganizationInvitations` | admin | — |
| POST | `/:organizationId/invitations/:invitationId/cancel` | `cancelInvitation` | admin | — |
| PATCH | `/:organizationId/members/:membershipId/status` | `updateMembershipStatus` | admin | — |
| POST | `/:organizationId/courses` | `createCourse` | admin | — |
| GET | `/:organizationId/courses` | `getCourses` | active tenant member | — |
| GET | `/:organizationId/courses/:courseId` | `getCourseDetails` | active tenant member | — |
| PATCH | `/:organizationId/courses/:courseId` | `updateCourse` | admin | — |
| PATCH | `/:organizationId/courses/:courseId/status` | `updateCourseStatus` | admin | — |
| POST | `/:organizationId/batches` | `createBatch` | admin | — |
| GET | `/:organizationId/batches` | `getBatches` | admin | — |
| GET | `/:organizationId/batches/:batchId` | `getBatchDetails` | admin | — |
| PATCH | `/:organizationId/batches/:batchId` | `updateBatch` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/status` | `updateBatchStatus` | admin | — |
| POST | `/:organizationId/batches/:batchId/enrollments` | `createEnrollment` | admin | — |
| GET | `/:organizationId/batches/:batchId/enrollments` | `getEnrollments` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/enrollments/:enrollmentId/status` | `updateEnrollmentStatus` | admin | — |
| POST | `/:organizationId/parent-student-links` | `blockDirectGuardianLink` | admin | Origin |
| GET | `/:organizationId/parent-student-links` | `getParentStudentLinks` | admin | — |
| PATCH | `/:organizationId/parent-student-links/:linkId/status` | `revokeGuardianLink` | admin | Origin |
| GET | `/:organizationId/my-children` | `getMyChildren` | parent | — |
| POST | `/:organizationId/batches/:batchId/sessions` | `createClassSession` | admin | — |
| GET | `/:organizationId/batches/:batchId/sessions` | `getClassSessions` | admin, tutor | requireAttendanceBatch |
| GET | `/:organizationId/batches/:batchId/sessions/:sessionId` | `getClassSessionDetails` | admin, tutor | requireAttendanceBatch |
| PATCH | `/:organizationId/batches/:batchId/sessions/:sessionId/attendance` | `markAttendance` | admin, tutor | — |
| POST | `/:organizationId/batches/:batchId/sessions/:sessionId/finalize` | `finalizeAttendance` | admin, tutor | — |
| GET | `/:organizationId/my-attendance` | `getMyAttendance` | student | — |
| GET | `/:organizationId/my-children/:studentMembershipId/attendance` | `getChildAttendance` | parent | — |
| POST | `/:organizationId/batches/:batchId/assignments` | `createAssignment` | admin | — |
| GET | `/:organizationId/batches/:batchId/assignments` | `getAssignments` | admin | — |
| GET | `/:organizationId/batches/:batchId/assignments/:assignmentId` | `getAssignmentDetails` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/assignments/:assignmentId` | `updateAssignment` | admin | — |
| POST | `/:organizationId/batches/:batchId/assignments/:assignmentId/publish` | `publishAssignment` | admin | — |
| GET | `/:organizationId/my-assignments` | `getMyAssignments` | student | — |
| GET | `/:organizationId/my-assignments/:assignmentId` | `getMyAssignmentDetails` | student | — |
| POST | `/:organizationId/my-assignments/:assignmentId/submission` | `createSubmission` | student | — |
| GET | `/:organizationId/batches/:batchId/assignments/:assignmentId/submissions` | `getSubmissions` | admin, tutor | — |
| GET | `/:organizationId/batches/:batchId/assignments/:assignmentId/submissions/:submissionId` | `getSubmissionDetails` | admin, tutor | — |
| PATCH | `/:organizationId/batches/:batchId/assignments/:assignmentId/submissions/:submissionId/grade` | `gradeSubmission` | admin, tutor | — |
| GET | `/:organizationId/my-academic-progress` | `getMyAcademicProgress` | student | — |
| GET | `/:organizationId/my-children/:studentMembershipId/academic-progress` | `getChildAcademicProgress` | parent | — |
| POST | `/:organizationId/batches/:batchId/examinations` | `createExamination` | admin | — |
| GET | `/:organizationId/batches/:batchId/examinations` | `getExaminations` | admin | — |
| GET | `/:organizationId/batches/:batchId/examinations/:examinationId` | `getExaminationDetails` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/examinations/:examinationId` | `updateExamination` | admin | — |
| POST | `/:organizationId/batches/:batchId/examinations/:examinationId/schedule` | `scheduleExamination` | admin | — |
| GET | `/:organizationId/batches/:batchId/examinations/:examinationId/papers/:paperId/marks` | `getExamPaperMarks` | admin, tutor | — |
| PATCH | `/:organizationId/batches/:batchId/examinations/:examinationId/papers/:paperId/marks` | `recordExamPaperMarks` | admin, tutor | — |
| POST | `/:organizationId/batches/:batchId/examinations/:examinationId/publish-results` | `publishExamResults` | admin | — |
| GET | `/:organizationId/my-examinations` | `getMyExaminations` | student | — |
| GET | `/:organizationId/my-examinations/:examinationId/result` | `getMyExamResult` | student | — |
| GET | `/:organizationId/my-children/:studentMembershipId/examinations` | `getChildExaminations` | parent | — |
| GET | `/:organizationId/my-children/:studentMembershipId/examinations/:examinationId/result` | `getChildExamResult` | parent | — |
| POST | `/:organizationId/batches/:batchId/fee-structures` | `createFeeStructure` | admin | — |
| GET | `/:organizationId/batches/:batchId/fee-structures` | `getFeeStructures` | admin | — |
| GET | `/:organizationId/batches/:batchId/fee-structures/:feeStructureId` | `getFeeStructureDetails` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/fee-structures/:feeStructureId` | `updateFeeStructure` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/fee-structures/:feeStructureId/status` | `updateFeeStructureStatus` | admin | — |
| POST | `/:organizationId/batches/:batchId/invoices` | `issueInvoice` | admin | — |
| GET | `/:organizationId/batches/:batchId/invoices` | `getInvoices` | admin | — |
| GET | `/:organizationId/batches/:batchId/invoices/:invoiceId` | `getInvoiceDetails` | admin | — |
| PATCH | `/:organizationId/batches/:batchId/invoices/:invoiceId/terms` | `configureInvoiceTerms` | admin | — |
| POST | `/:organizationId/batches/:batchId/invoices/:invoiceId/payments` | `recordPayment` | admin | — |
| GET | `/:organizationId/batches/:batchId/invoices/:invoiceId/payments` | `getPayments` | admin | — |
| GET | `/:organizationId/batches/:batchId/invoices/:invoiceId/payment-schedule` | `getPaymentSchedule` | admin | — |
| GET | `/:organizationId/batches/:batchId/invoices/:invoiceId/payments/:paymentId/receipt` | `getPaymentReceipt` | admin | — |
| GET | `/:organizationId/my-finances` | `getMyFinances` | student | — |
| GET | `/:organizationId/my-finances/invoices/:invoiceId` | `getMyInvoice` | student | — |
| GET | `/:organizationId/my-finances/invoices/:invoiceId/payments/:paymentId/receipt` | `getMyReceipt` | student | — |
| GET | `/:organizationId/my-children/:studentMembershipId/finances` | `getChildFinances` | parent | — |
| GET | `/:organizationId/my-children/:studentMembershipId/finances/invoices/:invoiceId` | `getChildInvoice` | parent | — |
| GET | `/:organizationId/my-children/:studentMembershipId/finances/invoices/:invoiceId/payments/:paymentId/receipt` | `getChildReceipt` | parent | — |
| GET | `/:organizationId/finance-analytics` | `getFinanceAnalytics` | admin | — |
| GET | `/:organizationId/institute-profile` | `getInstituteProfile` | admin | — |
| PATCH | `/:organizationId/institute-profile` | `updateInstituteProfile` | admin | Origin |
| GET | `/:organizationId/my-teaching-batches` | `getMyTeachingBatches` | tutor | — |
| GET | `/:organizationId/my-teaching-batches/:batchId/assignments` | `getMyTeachingAssignments` | tutor | — |
| GET | `/:organizationId/my-teaching-batches/:batchId/examinations` | `getMyTeachingExaminations` | tutor | — |
| GET | `/:organizationId/guardian-requests` | `listGuardianRequests` | parent, student, admin | — |
| POST | `/:organizationId/guardian-requests` | `createGuardianRequest` | parent | Origin, guardianRequestLimit |
| PATCH | `/:organizationId/guardian-requests/:requestId/decision` | `decideGuardianRequest` | parent, student, admin | Origin, guardianRequestLimit |
| GET | `/:organizationId/teaching-profile` | `getTeachingProfile` | admin | — |
| PATCH | `/:organizationId/teaching-profile` | `updateTeachingProfile` | admin | Origin |

## authRoutes

| Method | Relative path | Handler | Authorization | Additional guards |
|---|---|---|---|---|
| POST | `/register` | `registerUser` | public/token or cookie proof | registrationLimit |
| POST | `/login` | `loginUser` | public/token or cookie proof | Origin |
| POST | `/refresh` | `refreshUserToken` | public/token or cookie proof | Origin |
| POST | `/logout` | `logoutUser` | public/token or cookie proof | Origin |
| POST | `/logout-all` | `logoutAllSessions` | authenticated | Origin |
| GET | `/me` | `existing identity handler` | authenticated | — |
| POST | `/verify-email` | `verifyEmail` | public/token or cookie proof | Origin, verificationLimit |
| POST | `/resend-verification` | `resendVerification` | public/token or cookie proof | Origin, resendLimit |
| POST | `/forgot-password` | `requestPasswordReset` | public/token or cookie proof | Origin, requestResetLimit |
| POST | `/reset-password` | `resetPassword` | public/token or cookie proof | Origin, resetPasswordLimit |
| GET | `/profile` | `getMyProfile` | authenticated | — |
| PATCH | `/profile/:role` | `updateMyRoleProfile` | authenticated | Origin |
| POST | `/roles` | `addAccountRole` | authenticated | Origin, addAccountRoleLimit |
