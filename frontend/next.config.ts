import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    // Next.js 16.4 では、保存した開発用キャッシュを再起動で読み戻すと、
    // 画面が無限に再読み込みされることがある（vercel/next.js#100267）。
    // npm run build のたびに開発サーバーを止めて再開するので、修正版が出るまで保存しない
    turbopackFileSystemCacheForDev: false,
    // D-148（利用者の指示）：一度開いた画面は30分、手元（メモリ）に残して使い回し、押した瞬間に出す。
    // 使い回したときは各画面が裏で API で中身だけを読み直す（lib/pageReuse.ts）。骨組み（loading.tsx）は static の5分（既定）
    staleTimes: {
      dynamic: 1800,
    },
  },
};

export default nextConfig;
