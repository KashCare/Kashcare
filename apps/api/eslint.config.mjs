import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist/**", "openapi.json"]),
  ...tseslint.configs.recommended,
  {
    rules: {
      // Only structured logs from src/common/log.ts; keeps PHI out of stray console output.
      "no-console": ["error", { allow: ["error"] }],
    },
  },
  { files: ["src/common/log.ts", "src/openapi.ts", "test/**"], rules: { "no-console": "off" } },
]);
