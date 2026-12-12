import { config } from "dotenv";

// Load local overrides without overwriting CI/explicit process environment variables.
config({ path: ".env.local", override: false, quiet: true });
config({ path: ".env", override: false, quiet: true });

// Ensure integration/unit tests never hit external Frankfurter or Open-Meteo APIs by default.
process.env.TABI_DISABLE_EXTERNAL_FX ??= "1";
process.env.TABI_DISABLE_EXTERNAL_WEATHER ??= "1";
process.env.VAULT_ENCRYPTION_KEY ??= "01".repeat(32);
