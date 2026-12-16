const { z } = require("zod");
const personalFields = require("../utils/profileFields");
const fields = require("../utils/instituteProfileFields");

// Signup may omit fields; the existing full profile editor fills missing values.
const roleProfilesSchema = z.object(
    Object.fromEntries(
        Object.entries(personalFields).map(([role, definitions]) => [
            role,
            z.object(Object.fromEntries(
                Object.entries(definitions).map(([field, max]) => [
                    field,
                    z.string().trim().max(max).optional()
                ])
            )).strict().optional()
        ])
    )
).strict();

const shape = Object.fromEntries(
    Object.entries(fields).map(([key, max]) => [
        key,
        z.string().trim().max(max)
    ])
);

shape.establishmentYear = shape.establishmentYear.refine(value =>
    value === "" || (
        /^\d{4}$/.test(value) &&
        Number(value) >= 1800 &&
        Number(value) <= new Date().getUTCFullYear()
    )
);
shape.teachingMode = z.enum(["", "online", "offline", "hybrid"]);
shape.contactEmail = shape.contactEmail.refine(value =>
    value === "" || z.string().email().safeParse(value).success
);
shape.contactPhone = shape.contactPhone.refine(value =>
    value === "" || /^(?=.*\d)[+\d ()-]{5,30}$/.test(value)
);
shape.website = shape.website.refine(value => {
    if (value === "") return true;
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
    } catch {
        return false;
    }
});

const instituteProfileSchema = z.object(shape).strict();

module.exports = {
    roleProfilesSchema,
    instituteProfileSchema
};
