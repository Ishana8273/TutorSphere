
const mongoose = require("mongoose");

const ClassSession = require("../models/ClassSession");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ParentStudentLink = require("../models/ParentStudentLink");


// Common response helper

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


// Verify active membership and global account

const eligibleMember = async (filter, role, session) => {

    const member = await Membership.findOne({
        ...filter,
        status: "active",
        roles: role,
    })
        .select("userId organizationId")
        .session(session)
        .lean();

    if (!member) return null;

    const user = await User.exists({
        _id: member.userId,
        accountStatus: "active",
        roles: role,
    }).session(session);

    return user ? member : null;
};


// Calculate attendance summary

const summarize = records => {

    const counts = {
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
    };

    for (const record of records) {

        if (!Object.hasOwn(counts, record.status)) {
            throw new Error(
                "Unexpected finalized attendance status."
            );
        }

        counts[record.status]++;
    }

    const applicableSessions =
        counts.present +
        counts.late +
        counts.absent;

    return {
        totalSessions: records.length,

        ...counts,

        applicableSessions,

        attendancePercentage: applicableSessions === 0
            ? null
            : Number(
                (100 * (counts.present + counts.late) /
                    applicableSessions).toFixed(2)
            ),
    };
};


// Generate student-specific attendance report

const getAttendanceReport = async (req, res, forParent) => {

    res.set("Cache-Control", "no-store");

    const month = req.query.month;

    if (
        typeof month !== "string" ||
        !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
    ) {
        return fail(res, 400, "Use month=YYYY-MM.");
    }

    const studentId = forParent
        ? req.params.studentMembershipId
        : req.tenant.membership._id;

    if (!mongoose.isObjectIdOrHexString(studentId)) {
        return fail(
            res,
            400,
            "Invalid student membership ID."
        );
    }

    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const {
                    organizationId,
                    membership,
                } = req.tenant;

                // Verify the requesting account

                const actor = await eligibleMember({

                    _id: membership._id,
                    organizationId,
                    userId: req.user._id,

                }, forParent ? "parent" : "student", session);

                if (!actor) {
                    return {
                        status: 403,
                        message: "Attendance access denied.",
                    };
                }

                let student = actor;

                // Verify guardian relationship

                if (forParent) {

                    const link = await ParentStudentLink.exists({

                        organizationId,

                        parentMembershipId: actor._id,

                        studentMembershipId: studentId,

                        status: "active",

                    }).session(session);

                    if (!link) {
                        return {
                            status: 404,
                            message: "Linked student not found.",
                        };
                    }

                    student = await eligibleMember({

                        organizationId,
                        _id: studentId,

                    }, "student", session);

                    if (!student) {
                        return {
                            status: 404,
                            message: "Linked student not found.",
                        };
                    }
                }

                // Retrieve only the requested student's
                // finalized monthly attendance records

                const records = await ClassSession.aggregate([

                    {
                        $match: {
                            organizationId: actor.organizationId,
                            status: "finalized",

                            date: {
                                $gte: month + "-01",
                                $lte: month + "-31",
                            },

                            "roster.studentMembershipId": student._id,
                        },
                    },

                    {
                        $unwind: "$roster",
                    },

                    {
                        $match: {
                            "roster.studentMembershipId": student._id,
                        },
                    },

                    {
                        $sort: {
                            date: 1,
                            startTime: 1,
                            _id: 1,
                        },
                    },

                    {
                        $project: {

                            _id: 0,

                            sessionId: "$_id",

                            batchId: 1,

                            date: 1,

                            startTime: 1,

                            endTime: 1,

                            timeZone: 1,

                            status: "$roster.status",
                        },
                    },

                ]).session(session);

                return {
                    status: 200,

                    report: {
                        studentMembershipId: student._id,
                        month,
                        summary: summarize(records),
                        records,
                    },
                };

            },
            {
                readConcern: {
                    level: "snapshot",
                },
            }
        );

        if (result.status !== 200) {

            return fail(
                res,
                result.status,
                result.message
            );
        }

        return res.status(200).json({

            success: true,

            data: {
                report: result.report,
            },

        });

    } catch (error) {

        console.error(
            "Attendance report error:",
            error.name,
            error.code || ""
        );

        return fail(
            res,
            500,
            "Unable to retrieve attendance report."
        );
    }
};


// Student retrieves their own attendance

const getMyAttendance = (req, res) =>
    getAttendanceReport(req, res, false);


// Parent retrieves linked child's attendance

const getChildAttendance = (req, res) =>
    getAttendanceReport(req, res, true);


module.exports = {
    getMyAttendance,
    getChildAttendance,
};
