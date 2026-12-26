// テストから読む画面のコードが、ほかのコードを `@/…`・拡張子なしで読めるようにする（Next.js の決まりに合わせる）。
// 先にこのファイルを import し、読みたいコードは後から await import() で読む
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/") || specifier.startsWith(".")) {
      const url = specifier.startsWith("@/")
        ? new URL(specifier.slice(2), SRC)
        : new URL(specifier, context.parentURL);
      if (
        !existsSync(fileURLToPath(url)) &&
        existsSync(fileURLToPath(url) + ".ts")
      ) {
        return nextResolve(`${url.href}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
