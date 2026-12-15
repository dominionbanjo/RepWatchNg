/** @type {import('jest').Config} */
module.exports = {
  rootDir: ".",
  // Regex matching is used instead of globs: Jest glob matching returned
  // zero matches for these paths on Windows in this workspace.
  testRegex: "test/unit/[^/\\\\]+\\.spec\\.ts$",
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.json" }],
  },
  moduleFileExtensions: ["ts", "js", "json"],
  testEnvironment: "node",
};
