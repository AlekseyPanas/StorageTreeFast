import javascript from "@eslint/js";
import typescript from "typescript-eslint";

/**
 * Lint rules double as the "clean code" verifier: explanatory names,
 * small functions, no hidden complexity.
 */
export default typescript.config(
  { ignores: ["dist/**", "node_modules/**", "data/**"] },
  javascript.configs.recommended,
  ...typescript.configs.recommended,
  {
    rules: {
      "id-length": [
        "error",
        {
          min: 3,
          exceptions: ["id", "ok", "to", "ai", "ip", "db", "_"],
          properties: "never",
        },
      ],
      "max-lines-per-function": ["warn", { max: 80, skipBlankLines: true, skipComments: true }],
      complexity: ["warn", 14],
      "max-depth": ["warn", 4],
      "no-console": "off",
      eqeqeq: ["error", "always"],
      "prefer-const": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
);
