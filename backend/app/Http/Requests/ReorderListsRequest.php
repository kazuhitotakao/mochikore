<?php

namespace App\Http\Requests;

use App\Models\PackingListSortOrder;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-78 自分のリスト一覧を、自分で並べた順に並べ替える（F-41、SC-05、D-170）。
 */
class ReorderListsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-38：ここでは形だけを確かめる。今見られないリスト（削除された・外された・他人・存在しない）は、
     * ListOrderService が順番から外して残りを保存する（ほかの人の操作で一覧が変わっても並べ替えを失敗させない）。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // リストが1件もない人だけ [] を送れるので、required ではなく present にする
            'list_ids' => ['bail', 'present', 'array', 'list', 'max:'.PackingListSortOrder::MAX_LISTS],
            // C-02：JSON の正の整数だけ。"1"・1.5 は変換せずに拒否する
            'list_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'list_ids.*' => __('validation.list_order.list_ids'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：並べた順のほかは受け取らない
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['list_ids']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }

    /**
     * @return list<int>
     */
    public function listIds(): array
    {
        return $this->validated('list_ids');
    }
}
