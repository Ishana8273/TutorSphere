const crypto = require("crypto");

const hashToken = (token) => {
    if(typeof token !== "string" || token.trim().length === 0){
        throw new Error("A valid token is required");
    }

    return crypto
           .createHash("sha256")
           .update(token, "utf8")
           .digest("hex");          
};

const generateTokenFamily = () => {
    return crypto.randomUUID();
};

module.exports={
    hashToken,
    generateTokenFamily,
}

// crypto.createHash("sha256"): Creates a cryptographic hash.

// .update(token): Supplies the original token.

// .digest("hex"): Returns a 64-character hexadecimal hash.

// crypto.randomUUID(): Generates a unique identifier for a token family.