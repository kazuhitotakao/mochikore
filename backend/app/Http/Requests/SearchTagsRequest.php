<?php

namespace App\Http\Requests;

use App\Models\Tag;
use Illuminate\Foundation\Http\FormRequest;

/**
 * API-95 「タグを選択」の画面で入力したときの候補（V-46・D-82）。画面は入力欄が空のときは呼ばない。
 * 空白や「#」を含んでも探すだけ（どのタグにも当たらない）なので、長さだけを確かめる。
 */
class SearchTagsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, array<mixed>>
     */
    public function rules(): array
    {
        return [
            'keyword' => ['bail', 'required', 'string', 'max:'.Tag::MAX_LENGTH],
        ];
    }

    /**
     * 入力欄は「タグ」なので、キーワード（公開リストの検索）ではなくタグの名前で伝える。
     *
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return ['keyword' => __('validation.attributes.tag')];
    }
}
