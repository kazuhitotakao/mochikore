<?php

namespace App\Http\Requests;

use App\Enums\ListSort;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * API-79 自分のリスト一覧のまとめ表示のカードの並び順を変える（F-41、SC-05、D-171）。
 */
class UpdateCombinedViewSortRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-39：リスト一覧の並び順（V-37）と同じ5つの値のどれか。小文字化などの変換はしない（C-01・C-02）。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'combined_view_sort' => ['bail', 'required', 'string', Rule::in(ListSort::values())],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'combined_view_sort.*' => __('validation.list_order.sort'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：並び順のほかは受け取らない
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['combined_view_sort']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }

    public function combinedViewSort(): ListSort
    {
        return ListSort::from($this->validated('combined_view_sort'));
    }
}
