// Import this before anything else in a test. dotenv keeps variables that are already set, so a
// test that misses a fake can only reach this dead address, never the database in .env.
process.env.DATABASE_URL = "postgres://test@127.0.0.1:1/none";
process.env.POLYMARKET_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

export {};
