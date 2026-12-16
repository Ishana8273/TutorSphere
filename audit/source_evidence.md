# Source evidence — Session 168

Line references are to `learningnotes_session167.md`, not to the local source tree. These are historical versions; targeted updates may exist later than a full archived block. Presence of a function, validator, guard or transaction is not proof that all paths are secure.

## Controller inventory

| Module | Recorded route handlers | Archived block evidence |
|---|---|---|
| `academicProgressController.js` | getMyAcademicProgress, getChildAcademicProgress | getMyAcademicProgress: 9144; getChildAcademicProgress: 9144 |
| `accountRoleController.js` | addAccountRole | addAccountRole: 41061 |
| `adminFinanceController.js` | getFinanceAnalytics | getFinanceAnalytics: 15747 |
| `assignmentController.js` | createAssignment, getAssignments, getAssignmentDetails, updateAssignment, publishAssignment | createAssignment: 7307; getAssignments: 7307; getAssignmentDetails: 7307; updateAssignment: 7307; publishAssignment: 7307 |
| `attendanceController.js` | requireAttendanceBatch, markAttendance, finalizeAttendance | requireAttendanceBatch: 53547; markAttendance: 53547; finalizeAttendance: 53547 |
| `attendanceReportController.js` | getMyAttendance, getChildAttendance | getMyAttendance: 6750; getChildAttendance: 6750 |
| `authController.js` | registerUser, loginUser, refreshUserToken, logoutUser, logoutAllSessions | registerUser: 38231; loginUser: 38231; refreshUserToken: 38231; logoutUser: 38231; logoutAllSessions: 38231 |
| `batchController.js` | createBatch, getBatches, getBatchDetails, updateBatch, updateBatchStatus | createBatch: 8019; getBatches: 8019; getBatchDetails: 8019; updateBatch: 8019; updateBatchStatus: 8019 |
| `classSessionController.js` | createClassSession, getClassSessions, getClassSessionDetails | createClassSession: 87609; getClassSessions: 87609; getClassSessionDetails: 87609 |
| `courseController.js` | createCourse, getCourses, getCourseDetails, updateCourse, updateCourseStatus | createCourse: 3856; getCourses: 3856; getCourseDetails: 3856; updateCourse: 3856; updateCourseStatus: 3856 |
| `emailVerificationController.js` | verifyEmail, resendVerification | verifyEmail: 29373; resendVerification: 29373 |
| `enrollmentController.js` | createEnrollment, getEnrollments, updateEnrollmentStatus | createEnrollment: 4416; getEnrollments: 4416; updateEnrollmentStatus: 4416 |
| `examMarksController.js` | getExamPaperMarks, recordExamPaperMarks | getExamPaperMarks: 87751; recordExamPaperMarks: 87751 |
| `examReportController.js` | getMyExaminations, getMyExamResult, getChildExaminations, getChildExamResult | Route/import or integration reference only |
| `examResultController.js` | publishExamResults | publishExamResults: 54043 |
| `examinationController.js` | createExamination, getExaminations, getExaminationDetails, updateExamination, scheduleExamination | createExamination: 9735; getExaminations: 9735; getExaminationDetails: 9735; updateExamination: 9735; scheduleExamination: 9735 |
| `feeStructureController.js` | createFeeStructure, getFeeStructures, getFeeStructureDetails, updateFeeStructure, updateFeeStructureStatus | getFeeStructures: 12172; getFeeStructureDetails: 12172 |
| `gradeController.js` | getSubmissions, getSubmissionDetails, gradeSubmission | getSubmissions: 87929; getSubmissionDetails: 87929; gradeSubmission: 87929 |
| `guardianRequestController.js` | guardianRequestLimit, createGuardianRequest, listGuardianRequests, decideGuardianRequest, blockDirectGuardianLink, revokeGuardianLink | guardianRequestLimit: 54247; createGuardianRequest: 54247; listGuardianRequests: 54247; decideGuardianRequest: 54247; blockDirectGuardianLink: 54247; revokeGuardianLink: 54247 |
| `instituteProfileController.js` | getInstituteProfile, updateInstituteProfile, getTeachingProfile, updateTeachingProfile | Route/import or integration reference only |
| `invitationController.js` | getMyInvitations, getOrganizationInvitations, cancelInvitation | getMyInvitations: 1495; getOrganizationInvitations: 1795; cancelInvitation: 1795 |
| `invoiceController.js` | issueInvoice, getInvoices, getInvoiceDetails, configureInvoiceTerms | issueInvoice: 13687; configureInvoiceTerms: 13687 |
| `organizationController.js` | createOrganization, getMyOrganizations, getOrganizationDetails, getOrganizationMembers, updateMembershipStatus | createOrganization: 38865; getMyOrganizations: 1189; getOrganizationDetails: 1300; getOrganizationMembers: 79193; updateMembershipStatus: 1868 |
| `parentStudentLinkController.js` | getParentStudentLinks, getMyChildren | getParentStudentLinks: 5371; getMyChildren: 5371 |
| `passwordResetController.js` | requestPasswordReset, resetPassword | requestPasswordReset: 91412; resetPassword: 31121 |
| `paymentController.js` | recordPayment, getPayments | Route/import or integration reference only |
| `paymentReportController.js` | getPaymentSchedule, getPaymentReceipt | Route/import or integration reference only |
| `profileController.js` | getMyProfile, updateMyRoleProfile | getMyProfile: 91412; updateMyRoleProfile: 33162 |
| `roleInvitationController.js` | createRoleInvitation, acceptRoleInvitation | createRoleInvitation: 44944; acceptRoleInvitation: 44944 |
| `studentFinanceController.js` | getMyFinances, getMyInvoice, getMyReceipt, getChildFinances, getChildInvoice, getChildReceipt | Route/import or integration reference only |
| `submissionController.js` | getMyAssignments, getMyAssignmentDetails, createSubmission | getMyAssignments: 7821; getMyAssignmentDetails: 7821; createSubmission: 7821 |
| `tutorTeachingController.js` | getMyTeachingBatches, getMyTeachingAssignments, getMyTeachingExaminations | Route/import or integration reference only |

## Model relationships and indexes

| Model | Model references | Archived block line | Declared indexes in recovered block |
|---|---|---|---|
| `Assignment` | Batch, Membership, Organization, User | 7221 | `{ organizationId: 1, batchId: 1, createdAt: -1, _id: -1, }`; `{ organizationId: 1, studentMembershipIds: 1, status: 1, dueAt: 1, }` |
| `Batch` | Course, Membership, Organization, User | 4580 | `{ organizationId: 1, code: 1 }, { unique: true }`; `{ organizationId: 1, courseId: 1, status: 1 }` |
| `ClassSession` | Batch, Membership, Organization, User | 6249 | `{ organizationId: 1, batchId: 1, date: 1 }, { unique: true }` |
| `Course` | Organization, User | 3797 | `{ organizationId: 1, code: 1 }, { unique: true }`; `{ organizationId: 1, status: 1 }` |
| `Enrollment` | Batch, Membership, Organization, User | 4376 | `{ organizationId: 1, batchId: 1, studentMembershipId: 1 }, { unique: true }`; `{ organizationId: 1, batchId: 1, status: 1 }`; `{ organizationId: 1, studentMembershipId: 1, status: 1 }` |
| `ExamPaperResult` | Batch, Examination, Membership, Organization, User | 10295 | `{ organizationId: 1, examinationId: 1, paperId: 1, }, { unique: true }` |
| `Examination` | Batch, Membership, Organization, User | 11444 | `{ organizationId: 1, batchId: 1, createdAt: -1, _id: -1 }`; `{ organizationId: 1, batchId: 1, status: 1 }`; `{ organizationId: 1, studentMembershipIds: 1, scheduledAt: -1, _id: -1 }` |
| `FeeStructure` | Batch, Organization, User | 12090 | `{ organizationId: 1, code: 1 }, { unique: true }`; `{ organizationId: 1, batchId: 1, createdAt: -1, _id: -1 }`; `{ organizationId: 1, batchId: 1, status: 1 }` |
| `GuardianRequest` | Membership, Organization, ParentStudentLink, User | 48500 | No standalone index call matched; inspect inline or multiline definitions |
| `Invitation` | Organization, User | 8345 | `{ organizationId: 1, invitedUserId: 1 }, { unique: true, partialFilterExpression: { status: "pending" }, }`; `{ invitedUserId: 1, status: 1, expiresAt: 1 }` |
| `Invoice` | Batch, FeeStructure, Membership, Organization, User | 13574 | `{ organizationId: 1, feeStructureId: 1, studentMembershipId: 1, billingKey: 1 }, { unique: true }`; `{ organizationId: 1, batchId: 1, issuedAt: -1, _id: -1 }`; `{ organizationId: 1, studentMembershipId: 1, issuedAt: -1, _id: -1 }` |
| `Membership` | Organization, User | 53417 | `{ organizationId: 1, userId: 1 }, { unique: true }`; `{ userId: 1, status: 1 }` |
| `Organization` | User | 34943 | `{ createdBy: 1, status: 1 }` |
| `ParentStudentLink` | Membership, Organization, User | 5307 | `{ organizationId: 1, parentMembershipId: 1, studentMembershipId: 1, }, { unique: true }`; `{ organizationId: 1, parentMembershipId: 1, status: 1 }`; `{ organizationId: 1, studentMembershipId: 1, status: 1 }` |
| `Payment` | Batch, Invoice, Membership, Organization, User | 14234 | `{ organizationId: 1, requestId: 1 }, { unique: true }`; `{ organizationId: 1, reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: "string" } } }`; `{ organizationId: 1, invoiceId: 1, recordedAt: -1, _id: -1 }` |
| `Session` | Referenced in controllers | Not recovered as a full fenced model | Verify current local schema and indexes |
| `Submission` | Assignment, Batch, Membership, Organization, User | 8650 | `{ organizationId: 1, assignmentId: 1, studentMembershipId: 1, }, { unique: true }` |
| `User` | — | 32923 | `{ roles: 1, accountStatus: 1 }` |

## Validation and middleware

Recorded validator module references: `assignmentValidator.js`, `attendanceValidator.js`, `authValidator.js`, `batchValidator.js`, `classSessionValidator.js`, `courseValidator.js`, `enrollmentValidator.js`, `examMarksValidator.js`, `examinationValidator.js`, `feeStructureValidator.js`, `gradeValidator.js`, `invitationValidator.js`, `invoiceValidator.js`, `organizationValidator.js`, `parentStudentLinkValidator.js`, `paymentValidator.js`, `profileInputValidator.js`, `submissionValidator.js`. Inline validation also appears in account-role and guardian-request controllers. This is a module inventory, not exhaustive payload fuzzing.

- Authentication: JWT signature verification, current account lookup, authVersion and active status (Session 129, around line 31033).
- Tenant middleware: active membership and active organization, scoped context, no-store (Session 42, around line 1257).
- Role middleware: any-of organization roles, rejects missing or inactive membership, validates configuration (Session 43, around line 1340).
- Trusted Origin and refresh cookie: exact origin, HttpOnly, SameSite strict, production Secure and auth cookie path (around line 690).
- Scoped learner names: tenant-scoped student membership lookup and allowlisted names in the same read transaction (Session 163, around line 88092).
- Conflict of interest: transaction-aware academic write guards in Session 153, around line 53446; validate live concurrent approval, revocation and grading.
- Verify the exact installed middleware, exported handlers and physical indexes locally; not every full current file was available.
