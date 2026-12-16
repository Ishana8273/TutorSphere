const { z } = require("zod");
const { roleProfilesSchema } = require("./profileInputValidator");

const registerSchema = z.object({
    firstName: z.string()
        .trim()
        .min(2, "First name must contain at least 2 characters")
        .max(50),

    lastName: z.string()
        .trim()
        .min(2, "Last name must contain at least 2 characters")
        .max(50),

    email: z.string()
        .trim()
        .email("Please provide a valid email address")
        .max(254)
        .transform((value) => value.toLowerCase()),

    password: z.string()
        .min(8, "Password must contain at least 8 characters")
        .refine(
            (value) => Buffer.byteLength(value, "utf8") <= 72,
            "Password cannot exceed 72 bytes"
        ),

    roles: z.array(
        z.enum(["student", "parent", "tutor"])
    )
        .min(1, "Select at least one role")
        .refine(
            (roles) => new Set(roles).size === roles.length,
            "Duplicate roles are not allowed"
        ),
    roleProfiles: roleProfilesSchema.optional(),
}).strict().superRefine((data, ctx) => {
    for (const role of Object.keys(data.roleProfiles ?? {})) {
        if (!data.roles.includes(role)) {
            ctx.addIssue({
                code: "custom",
                path: ["roleProfiles", role],
                message: "Profile role must match a selected account role."
            });
        }
    }
});

const loginSchema = z.object({
    email: z.string()
        .trim()
        .email("Please provide a valid email address")
        .max(254)
        .transform((value) => value.toLowerCase()),

    password: z.string()
        .min(1, "Password is required"),
});

module.exports = {
    registerSchema,
    loginSchema,
};
// We'll use Zod for server-side input validation.