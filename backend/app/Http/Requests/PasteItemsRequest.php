<?php

namespace App\Http\Requests;

use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * API-74 貼り付けた文から、グループと項目をまとめて追加する（F-40、D-161、V-34）。
 * 文の読み取り（行の頭の印・見出し）は画面が行い、ここではグループ名と項目（名前とチェック状態、D-163）だけを受け取る。
 */
class PasteItemsRequest extends FormRequest
{
    use NormalizesListText;

    private const FIELDS = ['items', 'groups'];

    private const GROUP_FIELDS = ['name', 'items'];

    private const ITEM_FIELDS = ['name', 'is_checked'];

    public function authorize(): bool
    {
        return true;
    }

    /**
     * V-34：ここでは形と長さだけを確かめる。同じ名前の今あるグループ・グループの数・安全上限は、
     * 親リストをロックした後に PackingListItemService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        // V-08：項目名は追加（API-10）と同じ。同じ名前も別の項目として足す（D-29）
        $itemName = ['bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB];
        // D-163：チェック状態を引き継ぐときだけ true。引き継がないときは画面が全部 false で送る
        $checked = ['bail', 'required', 'boolean:strict'];

        return [
            // 空なら []。省略・null・配列でないものは拒否する（C-02）
            'items' => ['bail', 'present', 'array', 'list'],
            // D-163：項目は {name, is_checked}。is_checked は JSON の true/false だけ（C-02）
            'items.*' => ['bail', 'required', 'array'],
            'items.*.name' => $itemName,
            'items.*.is_checked' => $checked,
            // 1回で今あるものを含めて20個を超えることはできないので、送る数も20個まで
            'groups' => ['bail', 'present', 'array', 'list', 'max:'.PackingListGroup::MAX_PER_LIST],
            'groups.*' => ['bail', 'required', 'array'],
            // V-14：グループ整理（API-30）と同じ。送る中の同名も、照合順序に頼らず完全一致で比べる
            'groups.*.name' => [
                'bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB,
                Rule::notIn([PackingListGroup::RESERVED_NAME]), 'distinct:strict',
            ],
            // [] なら空のグループを作る
            'groups.*.items' => ['bail', 'present', 'array', 'list'],
            'groups.*.items.*' => ['bail', 'required', 'array'],
            'groups.*.items.*.name' => $itemName,
            'groups.*.items.*.is_checked' => $checked,
        ];
    }

    /**
     * 項目名は API-10 と同じ文にする。lang の custom にあるグループ整理（API-30）の groups.* の文は、
     * 階層をまたいで groups.0.items.0 にも当たるので、ここで先に決めておく（ここの * は1階層だけに当たる）。
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $invalid = __('validation.paste_items.invalid');
        $itemName = $this->itemNameMessages();

        $messages = [
            'items.present' => $invalid,
            'items.array' => $invalid,
            'items.list' => $invalid,
            'groups.present' => $invalid,
            'groups.array' => $invalid,
            'groups.list' => $invalid,
            'groups.max' => __('validation.paste_items.group_limit'),
            'groups.*.required' => $invalid,
            'groups.*.array' => $invalid,
            'groups.*.items.present' => $invalid,
            'groups.*.items.array' => $invalid,
            'groups.*.items.list' => $invalid,
            'items.*.required' => $invalid,
            'items.*.array' => $invalid,
            'groups.*.items.*.required' => $invalid,
            'groups.*.items.*.array' => $invalid,
        ];
        // lang の custom の groups.*.name（グループ名の文）は groups.0.items.0.name にも当たるので、項目名の文を先に決める
        foreach ($itemName as $rule => $message) {
            $messages["items.*.name.{$rule}"] = $message;
            $messages["groups.*.items.*.name.{$rule}"] = $message;
        }
        foreach (['required', 'boolean'] as $rule) {
            $messages["items.*.is_checked.{$rule}"] = __('validation.custom.is_checked.boolean');
            $messages["groups.*.items.*.is_checked.{$rule}"] = __('validation.custom.is_checked.boolean');
        }

        return $messages;
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            // C-03：定義していない項目（groups[] の中の check_mode なども）は受け付けない
            foreach (array_diff(array_keys($this->getInputSource()->all()), self::FIELDS) as $field) {
                $validator->errors()->add((string) $field, __('validation.undefined_field'));
            }

            $items = $this->input('items');
            $groups = $this->input('groups');
            if (! is_array($items) || ! is_array($groups)) {
                return;
            }

            $count = count($items);
            $this->rejectUndefinedItemFields($validator, 'items', $items);
            foreach ($groups as $index => $group) {
                if (! is_array($group)) {
                    continue;
                }
                foreach (array_diff(array_keys($group), self::GROUP_FIELDS) as $field) {
                    $validator->errors()->add("groups.{$index}.{$field}", __('validation.undefined_field'));
                }
                if (is_array($group['items'] ?? null)) {
                    $count += count($group['items']);
                    $this->rejectUndefinedItemFields($validator, "groups.{$index}.items", $group['items']);
                }
            }

            // V-34：項目もグループもないときは足すものがない。項目は items と groups[].items を合わせて数える
            if ($count === 0 && $groups === []) {
                $validator->errors()->add('items', __('validation.paste_items.empty'));
            } elseif ($count > PackingListItem::MAX_PASTED) {
                $validator->errors()->add('items', __('validation.paste_items.max'));
            }
        }];
    }

    /**
     * C-03：項目の中の定義していない項目（memo など）は受け付けない。
     *
     * @param  array<mixed>  $items
     */
    private function rejectUndefinedItemFields(Validator $validator, string $path, array $items): void
    {
        foreach ($items as $index => $item) {
            if (! is_array($item)) {
                continue;
            }
            foreach (array_diff(array_keys($item), self::ITEM_FIELDS) as $field) {
                $validator->errors()->add("{$path}.{$index}.{$field}", __('validation.undefined_field'));
            }
        }
    }

    /**
     * V-08 の項目名の文（attribute は「項目名」）。
     *
     * @return array<string, string>
     */
    private function itemNameMessages(): array
    {
        $attribute = ['attribute' => __('validation.attributes.name')];

        return [
            'required' => __('validation.required', $attribute),
            'string' => __('validation.string', $attribute),
            'max' => __('validation.max.string', [...$attribute, 'max' => 100]),
            'not_regex' => __('validation.not_regex', $attribute),
        ];
    }
}
