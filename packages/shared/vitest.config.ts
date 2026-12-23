export default {
  test: {
    name: "@winning/shared",
    projects: [
      { extends: "../../vitest.node.ts", test: { name: "node" } },
      { extends: "../../vitest.dom.ts", test: { name: "dom" } },
    ],
  },
};
