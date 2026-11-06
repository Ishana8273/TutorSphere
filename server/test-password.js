
const {
    hashPassword,
    comparePassword,
} = require("./utils/password");

const testPassword = "TutorSphere@2026";

const testPasswordHashing = async () => {
    try {
        console.log("Testing password hashing...");

        const hashedPassword = await hashPassword(testPassword);

        console.log("Password hashed successfully!");
        console.log("Original password:", testPassword);
        console.log("Hashed password:", hashedPassword);

        const correctPassword = await comparePassword(
            testPassword,
            hashedPassword
        );

        const incorrectPassword = await comparePassword(
            "WrongPassword@123",
            hashedPassword
        );

        console.log("Correct password match:", correctPassword);
        console.log("Incorrect password match:", incorrectPassword);

    } catch (error) {
        console.error("Password test failed:", error.message);
    }
};

testPasswordHashing();
