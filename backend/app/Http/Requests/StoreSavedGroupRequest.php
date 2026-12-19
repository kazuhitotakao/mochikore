<?php

namespace App\Http\Requests;

use App\Enums\GroupCheckMode;
use App\Models\PackingListGroup;
use App\Models\SavedGroup;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreSavedGroupRequest extends FormRequest
{
    use NormalizesListText;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-21：名前は V-14（グループ名）、カテゴリーは V-05 と同じ条件。予約名「未分類」は使えない。
     * 同じカテゴリーの同名と100件の上限は SavedGroupService で確かめる。
     * V-29：check_mode（normal・repeat）は旧画面との互換用で受け取る。repeat は中の項目の設定に置き換える（D-248）。
     * D-172：リストの内容（SC-07）から保存するときは、中の項目の名前（V-08）を保存した順に送る。
     * グループ整理（SC-09）は送らない（同じ名前の候補の中の項目は変えない）。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'name' => [
                'bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB,
                Rule::notIn([PackingListGroup::RESERVED_NAME]),
            ],
            'category_id' => ['bail', 'required', 'integer:strict', Rule::exists('categories', 'id')],
            'check_mode' => ['bail', 'required', 'string', Rule::in(GroupCheckMode::values())],
            // 省略はできるが、送るなら配列（null・文字列は不可、C-02）。0件なら中の項目なしで保存する
            'items' => ['bail', 'sometimes', 'array', 'list', 'max:'.SavedGroup::MAX_ITEMS],
            // V-08：項目名は追加（API-10）と同じ。同じ名前も別の項目として持つ（D-29）
            'items.*' => ['bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB],
            'repeating_item_indexes' => ['bail', 'sometimes', 'array', 'list', 'max:'.SavedGroup::MAX_ITEMS],
            'repeating_item_indexes.*' => [
                'bail', 'required', 'integer:strict', 'distinct:strict',
                Rule::in(array_keys((array) $this->input('items', []))),
            ],
        ];
    }

    /**
     * V-21：グループ名として案内する（lang/ja/validation.php の saved_group）。
     *
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return ['name' => __('validation.saved_group.attribute')];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        // D-172：中の項目は V-08 の項目名の文にする（そのままでは :attribute が「items.0」になる）
        $item = ['attribute' => __('validation.attributes.name')];
        $invalid = __('validation.saved_group.items');

        return [
            'items.array' => $invalid,
            'items.list' => $invalid,
            'items.max' => __('validation.saved_group.items_max'),
            'items.*.required' => __('validation.required', $item),
            'items.*.string' => __('validation.string', $item),
            'items.*.max' => __('validation.max.string', [...$item, 'max' => 100]),
            'items.*.not_regex' => __('validation.not_regex', $item),
            'repeating_item_indexes.*.integer' => __('validation.saved_group.items'),
            'repeating_item_indexes.*.in' => __('validation.saved_group.items'),
            'repeating_item_indexes.*.distinct' => __('validation.saved_group.items'),
            'name.required' => __('validation.saved_group.required'),
            'name.not_in' => __('validation.saved_group.reserved'),
            'check_mode.required' => __('validation.check_mode'),
            'check_mode.string' => __('validation.check_mode'),
            'check_mode.in' => __('validation.check_mode'),
        ];
    }
}
