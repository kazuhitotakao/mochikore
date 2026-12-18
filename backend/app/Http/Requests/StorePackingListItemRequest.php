<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class StorePackingListItemRequest extends FormRequest
{
    use NormalizesListText;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $this->normalizeLineBreaks('memo');
    }

    /**
     * C-04：必須→型→長さ→形式の順に最初の違反だけを返す（bail）。
     * D-241：位置は group_id 単独で受け取らず、元の項目とグループを組にする。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // V-08：同じ名前も別の持ち物として追加する（D-29）
            'name' => ['bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB],
            // V-33：任意。省略・空文字・空白だけ・null はメモなし。途中の改行は残す（D-141）
            'memo' => ['bail', 'nullable', 'string', 'max:200'],
            'insert_after' => ['bail', 'sometimes', 'required', 'array:group_id,item_id'],
            'insert_after.group_id' => ['bail', 'required_with:insert_after', 'integer:strict', 'min:1', 'max:9007199254740991'],
            'insert_after.item_id' => ['bail', 'required_with:insert_after', 'integer:strict', 'min:1', 'max:9007199254740991'],
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        $position = __('validation.item_insert_position');

        return [
            'insert_after.*' => $position,
            'insert_after.group_id.*' => $position,
            'insert_after.item_id.*' => $position,
        ];
    }
}
