import antfu from "@antfu/eslint-config";
import globals from "globals";

const NSH = ["src/**", "test/**", "App.tsx"];

export default antfu(
  {
    typescript: true,
    react: false,
    stylistic: false,
    jsonc: true,
    yaml: false,
    markdown: false,
    toml: false,
    ignores: ["**/dist/**", "**/out/**", "**/.nsh/**"],
  },
  {
    rules: {
      "unicorn/number-literal-case": "off",
      "no-console": "off",
    },
  },
  {
    files: ["scripts/**/*.ts"],
    rules: {
      "antfu/no-top-level-await": "off",
    },
  },
  {
    files: NSH,
    rules: {
      "unicorn/prefer-node-protocol": "off",
    },
    languageOptions: {
      globals: {
        ...Object.fromEntries(
          Object.keys({ ...globals.browser, ...globals.node })
            .filter((name) => !(name in globals.es2021))
            .map((name) => [name, "off"]),
        ),
        Each: "readonly",
        If: "readonly",
      },
    },
  },
);
