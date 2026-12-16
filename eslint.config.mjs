// ESLint flat config (ESLint 9+). typescript-eslint supplies the TS parser and
// recommended rules; eslint-config-prettier is placed LAST so it switches off any
// stylistic rules that would fight Prettier (formatting is Prettier's job, not ESLint's).
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "frontend/**"] },
  { files: ["**/*.ts"], extends: [...tseslint.configs.recommended] },
  eslintConfigPrettier,
);
