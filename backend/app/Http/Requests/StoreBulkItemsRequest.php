<?php

namespace App\Http\Requests;

use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class StoreBulkItemsRequest extends FormRequest
{
    // C-02：JSON の整数は安全整数の範囲まで
    private const MAX_SAFE_INTEGER = 9007199254740991;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * ここでは形だけを確かめる。本人の候補か・revision が最新か・グループの数は、
     * 親リストをロックした後に PackingListItemService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // V-12：0〜200個の正の整数の配列。重複はだめ。
            // D-172・D-270：グループも戻す項目も選んでいないときは1件以上（空の配列・null は required で「1件以上」のエラーになる）
            'saved_item_ids' => [
                'bail', Rule::requiredIf(fn () => $this->isEmpty('saved_group_ids') && $this->isEmpty('item_ids')), 'present', 'array', 'list', 'max:200',
            ],
            'saved_item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-172：よく使うグループの ID。省略は []。数が多すぎるときは after() で「グループは20個まで」にする
            'saved_group_ids' => ['bail', 'sometimes', 'array', 'list'],
            'saved_group_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-270：「いつもの買い物」で選んだ、このリストの持ち物の ID（チェックを外して戻す）。省略・null は []。
            // このリストの持ち物か（この人に見えるか）は、親リストをロックした後に確かめる
            'item_ids' => ['bail', 'sometimes', 'nullable', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // V-13：0以上の JSON の整数。"1"・1.5・null は変換せずに拒否する
            'base_revision' => ['bail', 'required', 'integer:strict', 'min:0', 'max:'.self::MAX_SAFE_INTEGER],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        $choose = __('validation.custom.saved_item_ids.array');

        return [
            'saved_item_ids.present' => $choose,
            'saved_group_ids.array' => $choose,
            'saved_group_ids.list' => $choose,
            'saved_group_ids.*.integer' => $choose,
            'saved_group_ids.*.min' => $choose,
            'saved_group_ids.*.distinct' => $choose,
            'item_ids.array' => $choose,
            'item_ids.list' => $choose,
            'item_ids.max' => $choose,
            'item_ids.*.integer' => $choose,
            'item_ids.*.min' => $choose,
            'item_ids.*.distinct' => $choose,
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // D-172：1つのリストのグループは20個までなので、それより多く選んでも足せない。
            // 選び直しではなく、選んだまま理由を出す（API-74 と同じ errors._form）
            $savedGroupIds = $this->input('saved_group_ids');
            if (is_array($savedGroupIds) && count($savedGroupIds) > PackingListGroup::MAX_PER_LIST) {
                $validator->errors()->add('_form', __('validation.paste_items.group_limit'));
            }
        }];
    }

    private function isEmpty(string $key): bool
    {
        $ids = $this->input($key);

        return $ids === null || $ids === [];
    }
}
