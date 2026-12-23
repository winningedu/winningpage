export default {
  test: {
    name: "@winning/api",
    projects: [
      {
        extends: "../../vitest.node.ts",
        test: {
          name: "node",
          // node:test 기반이고 아직 Vitest로 이식되지 않았다(후속 task 10.2 이후 범위).
          // vitest run에 그대로 걸리면 "No test suite found"로 CI가 깨진다.
          exclude: ["_lib/serviceAccess.test.ts"],
        },
      },
      { extends: "../../vitest.dom.ts", test: { name: "dom" } },
    ],
  },
};
