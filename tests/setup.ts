import { config } from "dotenv";

// Load local overrides without overwriting CI/explicit process environment variables.
config({ path: ".env.local", override: false, quiet: true });
config({ path: ".env", override: false, quiet: true });
