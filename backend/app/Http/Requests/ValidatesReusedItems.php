<?php

namespace App\Http\Requests;

use App\Models\PackingListItem;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Validation\Validator;

/**
 * 新しく作らずに戻す、このリストの今ある項目（V-12、D-270・D-280・D-285）。一括追加（API-34）と、
 * 写真から足す API-101 で共有する。ここでは形だけを確かめ、このリストの項目か・見た後に買われたか・隠されたかは、
 * 親リストをロックした後に PackingListItemService で確かめる。
 */
trait ValidatesReusedItems
{
    // D-280：API が返す日時の形（マイクロ秒）。秒の小数が短い・ない形も同じ時刻として受け取る。ほかの書き方は変換せずに断る（C-02）
    private const SEEN_AT_FORMATS = ['Y-m-d\TH:i:s.u\Z', 'Y-m-d\TH:i:s.v\Z', 'Y-m-d\TH:i:s\Z'];

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    protected function reusedItemRules(): array
    {
        return [
            // D-270：「いつもの」などで選んだ、このリストの持ち物の ID（チェックを外して戻す）。省略・null は []。
            // このリストの持ち物かは、親リストをロックした後に確かめる
            'item_ids' => ['bail', 'sometimes', 'nullable', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-280：画面が見ていた、戻す項目の前回のチェックの日時（item_ids と同じ順・同じ数。API が返した UTC の文字のまま）。
            // 省略・null は比べない（開いたままの旧画面）。数が合うかは validateReusedItems で、見た後に買われたかは親リストをロックした後に確かめる
            'item_last_checked_ats' => ['bail', 'sometimes', 'nullable', 'array', 'list'],
            'item_last_checked_ats.*' => ['bail', 'nullable', 'string', 'date_format:'.implode(',', self::SEEN_AT_FORMATS)],
            // D-285・D-293：item_ids のうち、画面が隠した項目（隠したグループの中の項目も）と見ていて、再表示して戻すもの。
            // 省略・null は []（開いたままの旧画面。隠れている項目は変えない）。item_ids にあるかは validateReusedItems で確かめる
            'unhide_item_ids' => ['bail', 'sometimes', 'nullable', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            'unhide_item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
        ];
    }

    /**
     * @return array<string, string>
     */
    protected function reusedItemMessages(): array
    {
        $choose = __('validation.custom.saved_item_ids.array');

        return [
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

    protected function validateReusedItems(Validator $validator): void
    {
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
    }
}
