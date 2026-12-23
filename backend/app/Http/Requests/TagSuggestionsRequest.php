<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * API-94 「タグを選択」の画面のおすすめ（D-82）。クエリの category_id は、公開する（した）リストのカテゴリーで必須。
 * V-15 と同じく、十進数字だけの文字列で有効なカテゴリーのIDであること。
 */
class TagSuggestionsRequest extends FormRequest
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
            'category_id' => ['bail', 'required', 'string', 'regex:/\A[1-9][0-9]*\z/', 'integer', 'max:9007199254740991', Rule::exists('categories', 'id')],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['category_id.*' => __('validation.custom.category_id.exists')];
    }

    public function categoryId(): int
    {
        return (int) $this->validated('category_id');
    }
}
