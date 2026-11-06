
const bcrypt = require("bcrypt");

const SALT_ROUNDS = 12;

// Hash a password before storing it in MongoDB.
const hashPassword = async (password) => {
    if (typeof password !== "string") {
        throw new Error("Password must be a string");
    }

    if (password.length < 8) {
        throw new Error("Password must contain at least 8 characters");
    }

    if (Buffer.byteLength(password, "utf8") > 72) {
        throw new Error("Password cannot exceed 72 bytes");
    }

    return await bcrypt.hash(password, SALT_ROUNDS);
};

// Compare a login password with the stored hash.
const comparePassword = async (password, passwordHash) => {
    if (typeof password !== "string" || !passwordHash) {
        return false;
    }

    return await bcrypt.compare(password, passwordHash);
};

module.exports = {
    hashPassword,
    comparePassword,
};
