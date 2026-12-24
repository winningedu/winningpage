// 번들의 import.meta.env 와 같은 값을 dist/version.json 에 싣는다. 열려 있는 탭이 이 파일을 읽어
// 새 배포를 알아챈다. 배포 id 가 없는 빌드(로컬)는 파일을 만들지 않는다.
export function versionJson() {
  /** @type {string | undefined} */
  let id;
  return {
    name: "version-json",
    /** @param {{ env: Record<string, string | undefined> }} config */
    configResolved(config) {
      id = config.env.VITE_VERCEL_DEPLOYMENT_ID;
    },
    /** @this {{ emitFile: (file: import("vite").Rollup.EmittedAsset) => unknown }} */
    generateBundle() {
      if (!id) return;
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: JSON.stringify({ id }),
      });
    },
  };
}
