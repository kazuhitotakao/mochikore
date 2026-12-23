<?php

namespace App\Http\Requests;

use App\Models\Tag;

/**
 * V-45・D-82：公開リストに付けるタグ（API-14・96）。名前の配列で受け取り、登録済みのタグか新しいタグかは
 * TagService が決める。同じタグを2回送っても1つにまとめる。
 */
trait ValidatesTags
{
    /**
     * @param  'sometimes'|'present'  $presence  API-14 は省略できる（タグなし）、API-96 は今のタグを全部送る（[] で全部外す）
     * @return array<string, array<mixed>>
     */
    private function tagRules(string $presence): array
    {
        return [
            // C-02：JSON の配列だけ。null・オブジェクトは拒否する
            'tags' => ['bail', $presence, 'array', 'list', 'max:'.Tag::MAX_PER_LIST],
            // C-01：標準の空白削除の後、1〜20文字。途中の空白・改行と「#」は使えない
            'tags.*' => ['bail', 'required', 'string', 'max:'.Tag::MAX_LENGTH, 'regex:'.Tag::NAME_PATTERN],
        ];
    }

    /**
     * 画面では「タグを選択」で選ぶだけなので、配列の形の違反は選び直しを案内する。
     * 1つずつの違反（空・型・長さ）は「タグ」の名前で標準の文にする。
     *
     * @return array<string, string>
     */
    private function tagMessages(): array
    {
        $invalid = __('validation.tags.invalid');

        return [
            'tags.present' => $invalid,
            'tags.array' => $invalid,
            'tags.list' => $invalid,
            'tags.max' => __('validation.tags.max'),
            'tags.*.regex' => __('validation.tags.chars'),
        ];
    }
}
