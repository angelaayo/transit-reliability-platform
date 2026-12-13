/**
 * Central configuration.
 *
 * All configuration comes from environment variables, so no secrets or
 * machine-specific values live in the committed code. The module fails LOUDLY
 * at startup if a required value is missing — a clear crash now beats a
 * confusing failure deep inside a database call later.
 */

// Node 24 can read a `.env` file with no third-party dependency. In CI or
// production the variables are already set in the real environment, so a
// missing `.env` file is not an error — we just fall back to process.env.
try {
  process.loadEnvFile();
} catch {
  // No .env file present; rely on the ambient environment.
}

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(
      `Missing required environment variable ${name}. ` +
        `Copy .env.example to .env, or set ${name} in your environment.`,
    );
  }
  return value;
}

export interface Config {
  /** Which agency adapter to run (e.g. "capmetro"). */
  agency: string;
  /** PostgreSQL connection string. */
  databaseUrl: string;
}

export const config: Config = {
  agency: process.env.AGENCY ?? "capmetro",
  databaseUrl: required("DATABASE_URL"),
};
