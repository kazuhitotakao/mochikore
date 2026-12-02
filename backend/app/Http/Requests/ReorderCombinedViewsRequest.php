<?php

namespace App\Http\Requests;

use App\Models\CombinedView;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * API-80 自分のリスト一覧のまとめ表示のカードを、手動で並べた順に並べ替える（F-41、SC-05、D-171）。
 */
class ReorderCombinedViewsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-40：ここでは形だけを確かめる。本人のものでない・もうないまとめ表示は、CombinedViewService が順番から外して
     * 残りを保存する（ほかの端末で消しても並べ替えを失敗させない。リスト一覧の V-38 と同じ）。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // まとめ表示が1件もない人だけ [] を送れるので、required ではなく present にする
            'combined_view_ids' => ['bail', 'present', 'array', 'list', 'max:'.CombinedView::MAX_PER_USER],
            // C-02：JSON の正の整数だけ。"1"・1.5 は変換せずに拒否する
            'combined_view_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'combined_view_ids.*' => __('validation.list_order.list_ids'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：並べた順のほかは受け取らない
            foreach (array_diff(array_keys($this->getInputSource()->all()), ['combined_view_ids']) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }
        }];
    }

    /**
     * @return list<int>
     */
    public function combinedViewIds(): array
    {
        return $this->validated('combined_view_ids');
    }
}
