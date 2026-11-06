const mongoose = require("mongoose");

const connectDB = async () => {
    try {
        console.log("Connecting to MongoDB Atlas...");

        const connection = await mongoose.connect(
            process.env.MONGODB_URI,
            {
                serverSelectionTimeoutMS: 15000,
                connectTimeoutMS: 10000,
            }
        );

        console.log("MongoDB Connected Successfully!");
        console.log("Host:", connection.connection.host);
        console.log("Database:", connection.connection.name);

    } catch (error) {
        console.log("\n========== MONGODB DEBUG ==========");

        console.log("Error:", error.name);
        console.log("Message:", error.message);

        if (error.reason && error.reason.servers) {
            for (const [address, server] of error.reason.servers) {
                console.log("\nServer:", address);
                console.log("Server type:", server.type);

                if (server.error) {
                    console.log("Underlying error:");
                    console.log(server.error);
                    console.log("Cause:", server.error.cause);
                    console.log("Code:", server.error.code);
                }
            }
        }

        console.log("\n===================================");

        process.exit(1);
    }
};

module.exports = connectDB;