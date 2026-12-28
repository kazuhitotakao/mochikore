<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class ReorderGroupsRequest extends FormRequest
{
    use RejectsEmptyOrUndefinedFields;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-18：ここでは形だけを確かめる。同じリストの全グループを1回ずつ含むか（不足・他リスト）は、
     * 親リストをロックした後に GroupingService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // グループがないリストだけ [] を受け付けるので、required ではなく present にする
            'group_ids' => ['bail', 'present', 'array', 'list'],
            // C-02：JSON の正の整数だけ。"1"・1.5 は変換せずに拒否する
            'group_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-295：見出しが越えた未分類の項目の、新しい置き場所（どのグループのすぐ上か。null はいちばん下）。
            // 同じリストの未分類の項目・グループかは、ロックした後に GroupingService で確かめる
            'placements' => ['bail', 'sometimes', 'array', 'list'],
            'placements.*' => ['bail', 'required', 'array:item_id,above_group_id'],
            'placements.*.item_id' => ['bail', 'required', 'integer:strict', 'min:1', 'distinct:strict'],
            'placements.*.above_group_id' => ['bail', 'present', 'nullable', 'integer:strict', 'min:1'],
        ];
    }

    /**
     * @return list<string>
     */
    protected function editableFields(): array
    {
        return ['group_ids', 'placements'];
    }
}
