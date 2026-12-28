<?php

namespace App\Http\Requests;

use App\Models\PackingListItem;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class UpdatePackingListItemRequest extends FormRequest
{
    use NormalizesListText, RejectsEmptyOrUndefinedFields;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->normalizeLineBreaks('memo');
    }

    /**
     * C-03：送られた項目だけを確かめて変える（sometimes）。省略した項目は変えない。
     * 送られた null・空文字は省略と区別し、消せるのはメモだけにする。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // V-08：null・空文字・空白だけは必須のエラー
            'name' => ['bail', 'sometimes', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB],
            // V-33：送られた空文字・空白だけ・null はメモを消す（D-141）
            'memo' => ['bail', 'sometimes', 'nullable', 'string', 'max:200'],
            // V-09：JSON の true/false だけ。0/1・"true"・null は変換せずに拒否する
            'is_checked' => ['bail', 'sometimes', 'required', 'boolean:strict'],
            // V-43・D-264：繰り返し利用の設定はやめた。旧画面が送っても断らないよう形だけ確かめ、値は使わない
            'is_repeating' => ['bail', 'sometimes', 'required', 'boolean:strict'],
            // V-44・D-250：隠す（true）・再表示（false）。JSON の true/false だけ
            'is_hidden' => ['bail', 'sometimes', 'required', 'boolean:strict'],
            // V-09・D-272：「戻す」の取り消し（画面の「元に戻す」）。JSON の true/false だけで、is_checked か is_hidden と一緒に送る。
            // true は、戻す前の状態へ戻すとき（チェックを付ける is_checked: true・隠した状態へ戻す is_hidden: true、D-285）だけ
            'undo_reuse' => ['bail', 'sometimes', 'required', 'boolean:strict', function (string $attribute, mixed $value, \Closure $fail) {
                $sent = array_filter([$this->input('is_checked'), $this->input('is_hidden')], is_bool(...));
                if ($sent === [] || ($value === true && in_array(false, $sent, true))) {
                    $fail(__('validation.custom.undo_reuse.boolean'));
                }
            }],
            // V-09・D-293：隠したグループの中から戻した項目の取り消しに添える、グループを再表示する前の状態
            // （API-34 が返した reopened_groups の1つ）。省略・null はグループを変えない。隠した状態へ戻すときだけ送る
            'reopened_group' => ['bail', 'sometimes', 'nullable', 'array:id,was_checked,item_ids', function (string $attribute, mixed $value, \Closure $fail) {
                if ($this->input('undo_reuse') !== true || $this->input('is_hidden') !== true) {
                    $fail(__('validation.custom.undo_reuse.boolean'));
                }
            }],
            'reopened_group.id' => ['bail', 'required_with:reopened_group', 'integer:strict', 'min:1'],
            'reopened_group.was_checked' => ['bail', 'required_with:reopened_group', 'boolean:strict'],
            'reopened_group.item_ids' => ['bail', 'present_with:reopened_group', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'reopened_group.item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
        ];
    }

    /**
     * 画面では「元に戻す」「取り消す」を押すだけなので、どの項目の誤りでもチェックと同じ文で案内する。
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $again = __('validation.custom.undo_reuse.boolean');

        return [
            'reopened_group.array' => $again,
            'reopened_group.id.*' => $again,
            'reopened_group.was_checked.*' => $again,
            'reopened_group.item_ids.*' => $again,
            'reopened_group.item_ids.*.integer' => $again,
            'reopened_group.item_ids.*.min' => $again,
            'reopened_group.item_ids.*.distinct' => $again,
        ];
    }

    /**
     * API-11 で受け取る項目。グループの所属は API-30 だけで変える。
     *
     * @return list<string>
     */
    protected function editableFields(): array
    {
        return ['name', 'memo', 'is_checked', 'is_repeating', 'is_hidden', 'undo_reuse', 'reopened_group'];
    }
}
