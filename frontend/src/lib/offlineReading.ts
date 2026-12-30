/**
 * D-304：通信できないときに、端末に覚えた内容で画面を出している印。features/offline/OfflineScreen が渡す。
 * 受け取った画面は、使い回した画面と同じく裏で読み直し、読めるまで間を空けてくり返す
 */
export type OfflineReading = {
  /** 最新の内容を読めた。リストの画面は、そのリストのIDを渡す */
  onFresh: (listId?: number) => void;
};

/** 読み直しの返事を待つ時間。過ぎたら通信できないとみなして、少し後に読み直す */
export const OFFLINE_READ_TIMEOUT_MS = 15_000;
