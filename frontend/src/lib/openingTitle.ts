// D-148：押したカード・リスト名から受け取った、これから開く画面の見出し（画面の URL のパスごと）。
// 中身が届くまでの間（loading.tsx）に、本物の見出しの位置へ出すため。メモリだけに持ち、ブラウザには保存しない
export type ListStatus = {
  isPublic: boolean;
  hasShareLink: boolean;
  isCollaborating: boolean;
  isInviting: boolean;
};

type OpeningTitle = {
  title: string;
  // SC-07：カテゴリーと状態の印を一緒に出すため、押した時点の表示を受け取る。URL やトークンは持たない
  listBadges?: ListStatus & { category: string };
  // まとめ表示（SC-20）に並べるリストの数。2件なら分割表示の形で待つ（D-125）
  listCount?: number;
};

const openingTitles = new Map<string, OpeningTitle>();

/** これから開く画面の名前を覚える（リンクを押したときに呼ぶ） */
export function rememberOpeningTitle(path: string, opening: OpeningTitle) {
  openingTitles.set(path, opening);
}

/** これから開く画面の名前。リンクを押さずに開いた（URL を直接開いた）ときは undefined */
export function openingTitleOf(path: string): OpeningTitle | undefined {
  return openingTitles.get(path);
}
