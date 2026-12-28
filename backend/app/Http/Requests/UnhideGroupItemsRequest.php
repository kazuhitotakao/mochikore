<?php

namespace App\Http\Requests;

use App\Models\PackingListItem;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class UnhideGroupItemsRequest extends FormRequest
{
    use RejectsEmptyOrUndefinedFields;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-49・D-294：ここでは形だけを確かめる。グループの中の隠した項目かは、PackingListItemService で親リストをロックした後に見る。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'item_ids' => ['bail', 'required', 'array', 'list', 'max:'.PackingListItem::MAX_PER_LIST],
            // C-02：JSON の正の整数だけ。"1"・1.5 は変換せずに拒否する
            'item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
        ];
    }

    /**
     * 画面では「すべて再表示」を押すだけなので、どの違反でも読み直しを案内する（V-19 と同じ考え）。
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $message = __('validation.unhide_items.items');

        return [
            'item_ids.*' => $message,
            'item_ids.*.*' => $message,
        ];
    }

    /**
     * @return list<string>
     */
    protected function editableFields(): array
    {
        return ['item_ids'];
    }
}
