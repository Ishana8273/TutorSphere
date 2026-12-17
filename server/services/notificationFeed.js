const crypto = require("node:crypto");

const DAY = 86400000;
const WINDOW = 30 * DAY;
const LIMIT = 100;
const DEFAULTS = Object.freeze({
    assignments: true, attendance: true, examinations: true,
    announcements: true, reminders: true
});
const same = (a, b) => String(a) === String(b);
const asId = row => row._id;
const failure = (status, message) => ({ status, message });
const success = (data, status = 200) => ({ status, data });

function eventKey(scope, kind, source, variant = "") {
    return crypto.createHash("sha256").update(JSON.stringify([
        String(scope.organizationId), String(scope.membershipId),
        scope.role, kind, String(source), variant
    ])).digest("hex");
}

function preferenceView(row) {
    return Object.fromEntries(Object.keys(DEFAULTS).map(key => [
        key, row?.[key] ?? DEFAULTS[key]
    ]));
}

function buildFeed(events, readRows, preferences, now, limited = false) {
    const visible = new Map();
    for (const event of events) {
        const stamp = new Date(event.createdAt).getTime();
        if (!Number.isFinite(stamp) || stamp < now - WINDOW || stamp > now) continue;
        if (event.category !== "connections" && !preferences[event.category]) continue;
        visible.set(event.key, event);
    }
    const sorted = [...visible.values()].sort((a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt) || b.key.localeCompare(a.key));
    const read = new Map(readRows.map(row => [row.eventKey, row.readAt]));
    const rows = sorted.slice(0, LIMIT).map(event => ({
        ...event, readAt: read.get(event.key) || null
    }));
    return {
        rows, unreadCount: rows.filter(row => !row.readAt).length,
        limited: limited || sorted.length > LIMIT,
        windowDays: 30, limit: LIMIT
    };
}

function createService(models) {
    const {
        Organization, Membership, User, ParentStudentLink, Enrollment, Batch,
        Assignment, Submission, ClassSession, Examination, GuardianRequest,
        Announcement, Notification, NotificationPreference
    } = models;

    async function rows(model, filter, projection, ordering, max, session) {
        if (!session) throw new Error("Notification snapshot required.");
        return model.find(filter).select(projection).sort(ordering)
            .limit(max + 1).session(session).lean();
    }

    async function authenticate(req, role, session) {
        const { organizationId, membership } = req.tenant;
        const scope = { organizationId, membershipId: membership._id, role };
        const version = req.user.authVersion ?? 0;
        const versionScope = version === 0 ? {
            $or: [{ authVersion: 0 }, { authVersion: { $exists: false } }]
        } : { authVersion: version };
        const globalRole = role === "admin" ? "tutor" : role;
        const verified = ["student", "parent"].includes(role)
            ? { emailVerifiedAt: { $type: "date" } } : {};
        if (!await Organization.exists({ _id: organizationId, status: "active" }).session(session) ||
            !await Membership.exists({
                _id: membership._id, organizationId, userId: req.user._id,
                status: "active", roles: role
            }).session(session) ||
            !await User.exists({
                _id: req.user._id, accountStatus: "active", roles: globalRole,
                ...versionScope, ...verified
            }).session(session)) return null;
        return scope;
    }

    async function recipientScope(scope, session) {
        const { organizationId, membershipId, role } = scope;
        let learners = role === "student" ? [membershipId] : [];
        if (role === "parent") {
            const links = await rows(ParentStudentLink, {
                organizationId, parentMembershipId: membershipId, status: "active"
            }, "studentMembershipId", { _id: 1 }, 500, session);
            if (links.length > 500) return failure(409, "Too many linked learners for this feed.");
            const members = await rows(Membership, {
                organizationId, status: "active", roles: "student",
                _id: { $in: links.map(row => row.studentMembershipId) }
            }, "userId", { _id: 1 }, 500, session);
            const users = await rows(User, {
                _id: { $in: members.map(row => row.userId) },
                roles: "student", accountStatus: "active", emailVerifiedAt: { $type: "date" }
            }, "_id", { _id: 1 }, 500, session);
            const eligible = new Set(users.map(row => String(row._id)));
            learners = members.filter(row => eligible.has(String(row.userId))).map(asId);
        }

        // Batch announcements use current active enrollment or assigned staff;
        // academic events instead use immutable publication/attendance rosters.
        let batchFilter = { organizationId, status: "active" };
        if (role === "tutor") batchFilter.tutorMembershipId = membershipId;
        if (["student", "parent"].includes(role)) {
            const enrollments = await rows(Enrollment, {
                organizationId, studentMembershipId: { $in: learners }, status: "active"
            }, "batchId", { _id: 1 }, 2000, session);
            if (enrollments.length > 2000) return failure(409, "Too many enrollments for this feed.");
            batchFilter._id = { $in: enrollments.map(row => row.batchId) };
        }
        const batches = await rows(Batch, batchFilter, "_id", { _id: 1 }, 2000, session);
        if (batches.length > 2000) return failure(409, "Too many batches for this feed.");
        return { learners, batches: batches.map(asId) };
    }

    async function feed(scope, session, now = Date.now()) {
        const recipient = await recipientScope(scope, session);
        if (recipient.status) return recipient;
        const { learners, batches } = recipient;
        const { organizationId, membershipId, role } = scope;
        const preferences = preferenceView(await NotificationPreference.findOne(scope).session(session).lean());
        const events = [];
        let limited = false;
        const since = new Date(now - WINDOW);
        const until = new Date(now);
        const recent = { $gte: since, $lte: until };
        const emit = (kind, category, row, timestamp, title, body, variant = "") => {
            events.push({
                key: eventKey(scope, kind, row._id, variant),
                kind, category, title, body,
                createdAt: timestamp
            });
        };
        async function source(model, filter, projection, field) {
            const found = await rows(model, { organizationId, ...filter }, projection,
                { [field]: -1, _id: -1 }, LIMIT, session);
            if (found.length > LIMIT) limited = true;
            return found.slice(0, LIMIT);
        }
        const roster = { studentMembershipIds: { $in: learners } };
        const teaching = { batchId: { $in: batches } };
        const isLearner = role === "student" || role === "parent";
        if (isLearner && learners.length) {
            if (preferences.assignments) {
                for (const row of await source(Assignment, {
                    ...roster, status: "published", publishedAt: recent
                }, "publishedAt", "publishedAt")) {
                    emit("assignment_published", "assignments", row, row.publishedAt,
                        "Assignment published", "Open assignments or learning progress to review the new task.");
                }
                for (const row of await source(Submission, {
                    studentMembershipId: { $in: learners }, status: "evaluated", evaluatedAt: recent
                }, "evaluatedAt", "evaluatedAt")) {
                    emit("assignment_evaluated", "assignments", row, row.evaluatedAt,
                        "Assignment evaluated", "Feedback is available in learning progress.");
                }
            }
            if (role === "student" && preferences.reminders) {
                const upcoming = await source(Assignment, {
                    ...roster, status: "published", publishedAt: { $lte: until },
                    dueAt: { $gt: until, $lte: new Date(now + DAY) },
                    ...teaching
                }, "dueAt publishedAt", "dueAt");
                const submitted = await rows(Submission, {
                    organizationId, studentMembershipId: membershipId,
                    assignmentId: { $in: upcoming.map(asId) }
                }, "assignmentId", { _id: 1 }, LIMIT, session);
                const done = new Set(submitted.map(row => String(row.assignmentId)));
                for (const row of upcoming.filter(row => !done.has(String(row._id)))) {
                    const time = Math.max(new Date(row.publishedAt).getTime(), new Date(row.dueAt).getTime() - DAY);
                    emit("assignment_due", "reminders", row, new Date(time),
                        "Assignment due soon", "An unsubmitted assignment is due within 24 hours.");
                }
            }
            if (preferences.attendance) {
                for (const row of await source(ClassSession, {
                    "roster.studentMembershipId": { $in: learners },
                    status: "finalized", finalizedAt: recent
                }, "finalizedAt", "finalizedAt")) {
                    emit("attendance_finalized", "attendance", row, row.finalizedAt,
                        "Attendance finalized", "Your authorized attendance record is ready to review.");
                }
            }
        }
        if (role === "tutor" && preferences.assignments && batches.length) {
            for (const row of await source(Submission, {
                ...teaching, status: "submitted", submittedAt: recent
            }, "submittedAt", "submittedAt")) {
                emit("submission_received", "assignments", row, row.submittedAt,
                    "Assignment submitted", "A submission in your current teaching batch is ready for review.");
            }
        }
        if (preferences.examinations && ((isLearner && learners.length) || (role === "tutor" && batches.length))) {
            const audience = isLearner ? roster : teaching;
            for (const row of await source(Examination, {
                ...audience, status: { $in: ["scheduled", "results_published"] }, scheduledAt: recent
            }, "scheduledAt", "scheduledAt")) {
                emit("examination_scheduled", "examinations", row, row.scheduledAt,
                    "Examination scheduled", "Open examinations to review the published schedule.");
            }
            for (const row of await source(Examination, {
                ...audience, status: "results_published", resultsPublishedAt: recent
            }, "resultsPublishedAt", "resultsPublishedAt")) {
                emit("results_published", "examinations", row, row.resultsPublishedAt,
                    "Examination results published", "Published results are available in the authorized examination workspace.");
            }
        }

        // Connection events are non-optional and contain no names, scores, or
        // child identifiers. Academic data never depends on these events.
        if (role === "student" || role === "parent" || role === "admin") {
            const participant = role === "student" ? { studentMembershipId: membershipId }
                : role === "parent" ? { parentMembershipId: membershipId } : { status: "confirmed" };
            for (const row of await source(GuardianRequest, {
                ...participant, updatedAt: recent
            }, "status open expiresAt createdAt confirmedAt reviewedAt closedAt updatedAt", "updatedAt")) {
                if (row.open && new Date(row.expiresAt) <= until) continue;
                if (row.status === "pending" && role !== "student") continue;
                if (role === "admin" && row.status !== "confirmed") continue;
                if (row.status === "pending" || row.status === "confirmed") {
                    emit("guardian_request", "connections", row,
                        row.status === "confirmed" ? row.confirmedAt : row.createdAt,
                        "Guardian connection request", "Review the current request in Guardian connections.", row.status);
                } else if (["approved", "declined", "rejected", "cancelled"].includes(row.status)) {
                    emit("guardian_decision", "connections", row, row.closedAt || row.reviewedAt || row.updatedAt,
                        "Guardian connection updated", "Open Guardian connections to review its current status.", row.status);
                }
            }
            if (role !== "admin") {
                const participant = role === "student" ? { studentMembershipId: membershipId }
                    : { parentMembershipId: membershipId };
                for (const row of await source(ParentStudentLink, {
                    ...participant, status: "revoked", updatedAt: recent
                }, "updatedAt", "updatedAt")) {
                    emit("guardian_revoked", "connections", row, row.updatedAt,
                        "Guardian connection revoked", "Academic access through this connection has ended.",
                        new Date(row.updatedAt).toISOString());
                }
            }
        }
        if (preferences.announcements) {
            for (const row of await source(Announcement, {
                status: "active", audienceRoles: role, createdAt: recent,
                $or: [{ batchId: null }, { batchId: { $in: batches } }]
            }, "title body createdAt", "createdAt")) {
                emit("announcement", "announcements", row, row.createdAt, row.title, row.body);
            }
        }
        const candidate = buildFeed(events, [], preferences, now, limited);
        const readRows = await rows(Notification, {
            ...scope, eventKey: { $in: candidate.rows.map(row => row.key) }
        }, "eventKey readAt", { _id: 1 }, LIMIT, session);
        return success({
            ...buildFeed(candidate.rows, readRows, preferences, now, candidate.limited),
            preferences
        });
    }

    async function markRead(scope, keys, session, now = Date.now()) {
        const result = await feed(scope, session, now);
        if (!result.data) return result;
        const available = new Map(result.data.rows.map(row => [row.key, row]));
        const selected = keys || [...available.keys()];
        if (selected.some(key => !available.has(key))) return failure(404, "Notification not available.");
        const unread = selected.filter(key => !available.get(key).readAt);
        if (unread.length) {
            await Notification.bulkWrite(unread.map(eventKey => ({
                updateOne: {
                    filter: { ...scope, eventKey },
                    update: { $setOnInsert: {
                        ...scope, eventKey, readAt: new Date(now), expiresAt: new Date(now + 60 * DAY)
                    } },
                    upsert: true
                }
            })), { session, ordered: true });
        }
        return success({ marked: unread.length });
    }

    async function savePreferences(scope, values, session) {
        await NotificationPreference.updateOne(scope, {
            $set: values, $setOnInsert: scope
        }, { upsert: true, runValidators: true, session });
        return success({ preferences: values });
    }

    async function canPublish(scope, batchId, audience, session) {
        if (!["admin", "tutor"].includes(scope.role)) return false;
        if (scope.role === "tutor" && (!batchId || audience.some(role => !["student", "parent"].includes(role)))) return false;
        if (!batchId) return scope.role === "admin";
        return Boolean(await Batch.exists({
            organizationId: scope.organizationId, _id: batchId, status: "active",
            ...(scope.role === "tutor" ? { tutorMembershipId: scope.membershipId } : {})
        }).session(session));
    }

    function announcementView(row) {
        return {
            _id: row._id, batchId: row.batchId ?? null, audienceRoles: row.audienceRoles,
            title: row.title, body: row.body, status: row.status, createdAt: row.createdAt
        };
    }

    async function publish(scope, input, session) {
        if (!await canPublish(scope, input.batchId, input.audienceRoles, session)) {
            return failure(403, "Announcement audience is not authorized.");
        }
        const key = { organizationId: scope.organizationId,
            authorMembershipId: scope.membershipId, requestId: input.requestId };
        const existing = await Announcement.findOne(key).session(session).lean();
        if (existing) {
            const equal = same(existing.batchId ?? null, input.batchId) &&
                existing.title === input.title && existing.body === input.body &&
                JSON.stringify(existing.audienceRoles) === JSON.stringify(input.audienceRoles);
            return equal ? success({ announcement: announcementView(existing), replayed: true })
                : failure(409, "Announcement request ID already used with different details.");
        }
        const [created] = await Announcement.create([{ ...input, ...key }], { session });
        return success({ announcement: announcementView(created), replayed: false }, 201);
    }

    async function management(scope, session) {
        if (!["admin", "tutor"].includes(scope.role)) return failure(403, "Staff access required.");
        const recipient = await recipientScope(scope, session);
        if (recipient.status) return recipient;
        const found = await rows(Announcement, {
            organizationId: scope.organizationId,
            ...(scope.role === "tutor" ? {
                authorMembershipId: scope.membershipId, batchId: { $in: recipient.batches }
            } : {})
        }, "_id batchId audienceRoles title body status createdAt", { createdAt: -1, _id: -1 }, LIMIT, session);
        return success({ announcements: found.slice(0, LIMIT).map(announcementView),
            limited: found.length > LIMIT });
    }

    async function archive(scope, id, session) {
        if (!["admin", "tutor"].includes(scope.role)) return failure(403, "Staff access required.");
        const filter = { _id: id, organizationId: scope.organizationId,
            ...(scope.role === "tutor" ? { authorMembershipId: scope.membershipId } : {}) };
        const row = await Announcement.findOne(filter).session(session).lean();
        if (!row || (scope.role === "tutor" &&
            !await canPublish(scope, row.batchId, row.audienceRoles, session))) {
            return failure(404, "Announcement not found.");
        }
        if (row.status !== "archived") {
            await Announcement.updateOne(filter, {
                $set: { status: "archived", archivedAt: new Date() }
            }, { session, runValidators: true });
        }
        return success({ announcement: announcementView({ ...row, status: "archived" }) });
    }

    return { authenticate, recipientScope, feed, markRead, savePreferences, publish, management, archive };
}

module.exports = { createService, buildFeed, eventKey, preferenceView, DEFAULTS, LIMIT };
