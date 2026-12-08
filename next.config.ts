import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "@node-rs/argon2"],
  // Migrations are read from disk at runtime, so the serverless bundle must include them.
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
};

export default config;
