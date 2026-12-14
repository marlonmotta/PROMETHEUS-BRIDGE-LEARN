/**
 * Politica de Conventional Commits alinhada com .github/workflows/pr-title.yml.
 *
 * Branches de feature sao squash-merged em `develop`, entao o titulo do PR
 * e os commits locais seguem as mesmas regras.
 */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "subject-case": [2, "never", ["upper-case", "pascal-case", "start-case", "sentence-case"]],
    "type-enum": [
      2,
      "always",
      [
        "feat",
        "fix",
        "docs",
        "style",
        "refactor",
        "perf",
        "test",
        "build",
        "ci",
        "chore",
        "revert",
      ],
    ],
    "scope-enum": [
      2,
      "always",
      [
        "shared",
        "web",
        "desktop",
        "rust",
        "personas",
        "worker",
        "ui",
        "security",
        "a11y",
        "app",
        "views",
        "ci",
        "deps",
        "docs",
        "release",
      ],
    ],
  },
};
