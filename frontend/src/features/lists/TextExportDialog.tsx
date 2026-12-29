"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DialogCloseButton } from "@/components/DialogCloseButton";
import { openModal } from "@/components/openModal";
import { useBackdropDismiss } from "@/components/useBackdropDismiss";
import { readStored, writeStored } from "@/lib/deviceMemory";
import {
  DEFAULT_TEXT_EXPORT,
  TEXT_FORMATS,
  listToHtml,
  listToText,
  type TextExportOptions,
  type TextFormat,
  type TextSource,
} from "./listText";
import {
  SHARE_FAILED_MESSAGE,
  openShareSheet,
  useCanShare,
} from "./shareSheet";

// D-160（利用者の指示）：前回選んだ形・チェック済み・メモの選び方を、この端末のブラウザに覚える
const STORAGE_KEY = "mochikore:text-export";

// 形の違いはプレビューで見て分かるので、説明の文は添えない（ダイアログをスマホの画面に収めるため）
const FORMAT_LABELS: Record<TextFormat, string> = {
  bullets: "箇条書き",
  checkboxes: "チェック欄つき",
  names: "名前だけ",
};

function readOptions(): TextExportOptions {
  const raw = readStored(STORAGE_KEY);
  if (!raw) return DEFAULT_TEXT_EXPORT;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_TEXT_EXPORT;
    const stored = value as Partial<Record<keyof TextExportOptions, unknown>>;
    return {
      format: TEXT_FORMATS.includes(stored.format as TextFormat)
        ? (stored.format as TextFormat)
        : DEFAULT_TEXT_EXPORT.format,
      includeChecked:
        typeof stored.includeChecked === "boolean"
          ? stored.includeChecked
          : DEFAULT_TEXT_EXPORT.includeChecked,
      includeMemo:
        typeof stored.includeMemo === "boolean"
          ? stored.includeMemo
          : DEFAULT_TEXT_EXPORT.includeMemo,
    };
  } catch {
    return DEFAULT_TEXT_EXPORT;
  }
}

// D-178：文と書式つき（HTML、listToHtml）を1回のコピーで一緒に入れ、貼り先に選ばせる。
// 書式つきを入れられないブラウザ・断られたときは、文だけを入れる
async function writeToClipboard(text: string, html: string | null) {
  if (html !== null && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([text], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
      return;
    } catch {
      // 下で文だけを入れ直す
    }
  }
  await navigator.clipboard.writeText(text);
}

type Props = {
  source: TextSource;
  // 自分のリスト・共同編集のリスト（SC-07）は true。公開リスト（SC-11・SC-18）はチェックの状態を持たないので false（D-32）
  hasCheckStates: boolean;
  onClose: () => void;
};

/**
 * D-160「テキストでコピー」。リストの中身を選んだ形の文字にし、プレビューを見ながらコピーする。
 * 「コピー」は文と一緒に書式つきも入れ、Notion などでは見出し・箇条書き・チェック欄で貼れるようにする（D-178。プレビューは文だけ）。
 * スマホでは「送る」も出し、端末の共有画面から LINE などへそのまま送れるようにする（D-129 と同じ。送るのは文だけ）。
 * 選び方は前回のものを覚えておく。Esc・外枠を押すと閉じる（02_画面配置 共通5）。開いたときだけ置き、閉じたら親が外す
 */
export function TextExportDialog({ source, hasCheckStates, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const formatName = useId();
  const previewId = useId();
  const canShare = useCanShare();
  // 開いたときだけ描くので、覚えた値をそのまま初めの値にする
  const [options, setOptions] = useState<TextExportOptions>(readOptions);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const backdrop = useBackdropDismiss(onClose);

  useEffect(() => {
    openModal(ref.current);
  }, []);

  const effective: TextExportOptions = {
    ...options,
    // 公開リストはチェックの状態を持たないので、全部の項目を入れる（チェック欄つきは全部「□」）
    includeChecked: hasCheckStates ? options.includeChecked : true,
  };
  const text = listToText(source, effective);
  // 何も入らないとき、理由が分かるようにする（全部チェック済みで、チェック済みを入れていない）
  const emptyNote =
    source.items.length > 0
      ? "（チェックしていない項目がありません）"
      : "（項目がありません）";

  function update(next: Partial<TextExportOptions>) {
    const merged = { ...options, ...next };
    setOptions(merged);
    setStatus(null);
    setError(null);
    writeStored(STORAGE_KEY, JSON.stringify(merged));
  }

  async function copy() {
    if (!text) return;
    setError(null);
    try {
      await writeToClipboard(text, listToHtml(source, effective));
      setStatus("コピーしました。");
    } catch {
      // クリップボードを使えない端末では、文字を選んで自分でコピーしてもらう
      previewRef.current?.focus();
      previewRef.current?.select();
      setStatus("文字を選びました。コピーして使ってください。");
    }
  }

  async function shareToApps() {
    if (!text || sharing) return;
    setError(null);
    setStatus(null);
    setSharing(true);
    const result = await openShareSheet(text);
    setSharing(false);
    // 共有画面を閉じた（送らなかった）ときは何も出さない
    if (result === "failed") setError(SHARE_FAILED_MESSAGE);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
      // D-188（利用者の指示）：画面に収め、ボタンをいつも見せる。低い画面では、プレビューの欄を縮める（中は欄の中で動かして読む）
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl bg-background p-6 text-foreground backdrop:bg-overlay/50 open:flex open:flex-col"
    >
      <div className="flex min-h-0 flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-bold">
            テキストでコピー
          </h2>
          <DialogCloseButton onClick={onClose} />
        </div>

        <fieldset className="flex flex-col">
          <legend className="mb-1 text-sm font-bold">形式</legend>
          <div className="overflow-hidden rounded-xl border border-line">
            {TEXT_FORMATS.map((format) => {
              const checked = options.format === format;
              return (
                <label
                  key={format}
                  className={`flex min-h-11 items-center gap-3 border-b border-line-soft px-3 py-2 last:border-b-0 ${
                    checked
                      ? "bg-brand-soft press-soft"
                      : "press hover:bg-sunken"
                  }`}
                >
                  <input
                    type="radio"
                    name={formatName}
                    checked={checked}
                    onChange={() => update({ format })}
                    className="shrink-0"
                  />
                  {FORMAT_LABELS[format]}
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* 公開リストはチェックの状態がないので出さない。名前だけの形はメモを入れないので出さない（利用者の指示） */}
        {(hasCheckStates || options.format !== "names") && (
          <div className="flex flex-col">
            {hasCheckStates && (
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={options.includeChecked}
                  onChange={(event) =>
                    update({ includeChecked: event.target.checked })
                  }
                  className="size-5 shrink-0"
                />
                チェック済みも入れる
              </label>
            )}
            {options.format !== "names" && (
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  checked={options.includeMemo}
                  onChange={(event) =>
                    update({ includeMemo: event.target.checked })
                  }
                  className="size-5 shrink-0"
                />
                メモも入れる
              </label>
            )}
          </div>
        )}

        <div className="flex min-h-0 flex-col gap-1">
          <label htmlFor={previewId} className="text-sm font-bold">
            プレビュー
          </label>
          {/* コピーできない端末では、ここの文字を選んでもらう。書き換えはできない */}
          <textarea
            ref={previewRef}
            id={previewId}
            readOnly
            rows={6}
            value={text || emptyNote}
            className="field min-h-16 w-full resize-none text-sm leading-relaxed"
          />
          {status && (
            <p role="status" className="text-sm text-brand-deep">
              {status}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        {/* スマホでは「送る」を深い緑、「コピー」を枠のボタンにする（D-129 と同じ）。狭い幅では次の行へ送る */}
        <div className="mt-2 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className="btn-outline">
            閉じる
          </button>
          <button
            type="button"
            onClick={() => void copy()}
            disabled={!text}
            className={canShare ? "btn-outline" : "btn-primary"}
          >
            コピー
          </button>
          {canShare && (
            <button
              type="button"
              onClick={() => void shareToApps()}
              disabled={!text || sharing}
              className="btn-primary"
            >
              送る
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
