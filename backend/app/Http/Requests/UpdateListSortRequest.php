<?php

namespace App\Http\Requests;

use App\Enums\ListSort;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * API-77 自分のリスト一覧の並び順を変える（F-41、SC-05、D-170）。
 */
class UpdateListSortRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-37：5つの値のどれか。前後の空白は標準で削り、小文字化などの変換はしない（C-01・C-02）。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'list_sort' => ['bail', 'required', 'string', Rule::in(ListSort::values())],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'list_sort.*' => __('validation.list_order.sort'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：並び順のほかは受け取らない
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['list_sort']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }

    public function listSort(): ListSort
    {
        return ListSort::from($this->validated('list_sort'));
    }
}
