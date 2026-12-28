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

    // D-280：API が返す日時の形（マイクロ秒）。秒の小数が短い・ない形も同じ時刻として受け取る。ほかの書き方は変換せずに断る（C-02）
    private const SEEN_AT_FORMATS = ['Y-m-d\TH:i:s.u\Z', 'Y-m-d\TH:i:s.v\Z', 'Y-m-d\TH:i:s\Z'];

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
            // D-270：「いつもの」で選んだ、このリストの持ち物の ID（チェックを外して戻す）。省略・null は []。
            // このリストの持ち物かは、親リストをロックした後に確かめる
            'item_ids' => ['bail', 'sometimes', 'nullable', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-280：画面が見ていた、戻す項目の前回のチェックの日時（item_ids と同じ順・同じ数。API が返した UTC の文字のまま）。
            // 省略・null は比べない（開いたままの旧画面）。数が合うかは after() で、見た後に買われたかは親リストをロックした後に確かめる
            'item_last_checked_ats' => ['bail', 'sometimes', 'nullable', 'array', 'list'],
            'item_last_checked_ats.*' => ['bail', 'nullable', 'string', 'date_format:'.implode(',', self::SEEN_AT_FORMATS)],
            // D-285・D-293：item_ids のうち、画面が隠した項目（隠したグループの中の項目も）と見ていて、再表示して戻すもの。
            // 省略・null は []（開いたままの旧画面。隠れている項目は変えない）。item_ids にあるかは after() で確かめる
            'unhide_item_ids' => ['bail', 'sometimes', 'nullable', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'unhide_item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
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
            'item_last_checked_ats.array' => $choose,
            'item_last_checked_ats.list' => $choose,
            'item_last_checked_ats.*.string' => $choose,
            'item_last_checked_ats.*.date_format' => $choose,
            'unhide_item_ids.array' => $choose,
            'unhide_item_ids.list' => $choose,
            'unhide_item_ids.max' => $choose,
            'unhide_item_ids.*.integer' => $choose,
            'unhide_item_ids.*.min' => $choose,
            'unhide_item_ids.*.distinct' => $choose,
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

            // D-280：見ていた日時は、戻す項目と同じ数だけ送る（どの項目の日時か分からないものは使わない）
            $seen = $this->input('item_last_checked_ats');
            $itemIds = $this->input('item_ids');
            if (is_array($seen) && count($seen) !== (is_array($itemIds) ? count($itemIds) : 0)) {
                $validator->errors()->add('item_last_checked_ats', __('validation.custom.saved_item_ids.list'));
            }
            // D-285：再表示するのは、戻す項目として選んだものだけ。
            // 整数でない値（入れ子の配列など）は上の決まりが断るので、ここでは整数だけを比べる（array_diff は配列を文字に直せず失敗する）
            $unhide = $this->input('unhide_item_ids');
            if (is_array($unhide)) {
                $chosen = [];
                foreach (is_array($itemIds) ? $itemIds : [] as $id) {
                    if (is_int($id)) {
                        $chosen[$id] = true;
                    }
                }
                foreach ($unhide as $id) {
                    if (is_int($id) && ! isset($chosen[$id])) {
                        $validator->errors()->add('unhide_item_ids', __('validation.custom.saved_item_ids.list'));
                        break;
                    }
                }
            }
        }];
    }

    private function isEmpty(string $key): bool
    {
        $ids = $this->input($key);

        return $ids === null || $ids === [];
    }
}
