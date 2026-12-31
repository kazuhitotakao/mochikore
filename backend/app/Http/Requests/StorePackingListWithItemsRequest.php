<?php

namespace App\Http\Requests;

use App\Models\AiRequest;
use App\Models\PackingListGroup;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * API-100 写真から読み取って選んだ項目で、新しいリストを作る（F-53、D-308、V-51）。
 * リスト名・カテゴリー・説明文・くり返し使うリストの条件は、リストの作成（API-06）と同じ。
 */
class StorePackingListWithItemsRequest extends StorePackingListRequest
{
    use NormalizesListText;

    private const FIELDS = ['reading_id', 'title', 'category_id', 'description', 'is_recurring', 'items', 'groups'];

    private const GROUP_FIELDS = ['name', 'items'];

    private const ITEM_FIELDS = ['name', 'memo'];

    protected function prepareForValidation(): void
    {
        parent::prepareForValidation();

        // V-33：項目のメモ（グループの中も）も、途中の改行を LF にそろえてから数える。1件ずつ書き換えずに1回で行う
        foreach (['items', 'groups'] as $key) {
            $value = $this->input($key);
            if (! is_array($value)) {
                continue;
            }
            array_walk_recursive($value, function (mixed &$text, int|string $field) {
                if ($field === 'memo' && is_string($text)) {
                    $text = $this->toLineFeeds($text);
                }
            });
            $this->merge([$key => $value]);
        }
    }

    /**
     * V-51：ここでは形と長さだけを確かめる。本人の読み取りか・登録済みか・リストの件数は、
     * 本人の行をロックした後に PhotoReadingRegistrationService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        // V-08・V-33：項目名とメモは追加（API-10）と同じ。同じ名前も別の項目として足す（D-29）
        $itemName = ['bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB];
        $itemMemo = ['bail', 'nullable', 'string', 'max:200'];

        return [
            ...parent::rules(),
            // C-02：JSON の正の整数だけ。"1"・1.5 は変換せずに拒否する
            'reading_id' => ['bail', 'required', 'integer:strict', 'min:1', 'max:9007199254740991'],
            // 空なら []。省略・null・配列でないものは拒否する（C-02）
            'items' => ['bail', 'present', 'array', 'list'],
            'items.*' => ['bail', 'required', 'array'],
            'items.*.name' => $itemName,
            'items.*.memo' => $itemMemo,
            'groups' => ['bail', 'present', 'array', 'list'],
            'groups.*' => ['bail', 'required', 'array'],
            // V-14：グループ整理（API-30）と同じ。送る中の同名も、照合順序に頼らず完全一致で比べる
            'groups.*.name' => [
                'bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB,
                Rule::notIn([PackingListGroup::RESERVED_NAME]), 'distinct:strict',
            ],
            // 中の項目がないグループは作らない（画面は、中の項目を1つも選んでいないグループを送らない）
            'groups.*.items' => ['bail', 'present', 'array', 'list', 'min:1'],
            'groups.*.items.*' => ['bail', 'required', 'array'],
            'groups.*.items.*.name' => $itemName,
            'groups.*.items.*.memo' => $itemMemo,
        ];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        $name = __('validation.attributes.name');
        $memo = __('validation.attributes.memo');

        return [
            'items.*.name' => $name,
            'items.*.memo' => $memo,
            'groups.*.items.*.name' => $name,
            'groups.*.items.*.memo' => $memo,
        ];
    }

    /**
     * 画面に入力欄のない違反（読み取りの番号・配列の形）は、どれも読み取りのやり直しを案内する。
     * lang の custom にあるグループ整理（API-30）の groups.* の文は、階層をまたいで groups.0.items.0 にも当たるので、
     * 項目の形と項目名の文をここで先に決めておく（ここの * は1階層だけに当たる）。
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $invalid = __('validation.photo_items.invalid');

        return [
            'reading_id.*' => $invalid,
            'items.*' => $invalid,
            'groups.*' => $invalid,
            'groups.*.items.*' => $invalid,
            'groups.*.items.*.name.required' => __('validation.required'),
            'groups.*.items.*.name.string' => __('validation.string'),
            'groups.*.items.*.name.max' => __('validation.max.string'),
            'groups.*.items.*.name.not_regex' => __('validation.not_regex'),
        ];
    }

    /**
     * @return array<int, callable>
     */
    public function after(): array
    {
        return [function (Validator $validator) {
            $this->rejectUndefinedFields($validator, $this->getInputSource()->all(), self::FIELDS);

            $items = $this->input('items');
            $groups = $this->input('groups');
            if (! is_array($items) || ! is_array($groups)) {
                return;
            }

            // グループに入れない項目と、グループごとの項目
            $itemLists = ['items' => $items];
            foreach ($groups as $index => $group) {
                $this->rejectUndefinedFields($validator, $group, self::GROUP_FIELDS, "groups.{$index}.");
                if (is_array($group) && is_array($group['items'] ?? null)) {
                    $itemLists["groups.{$index}.items"] = $group['items'];
                }
            }
            foreach ($itemLists as $path => $list) {
                foreach ($list as $index => $item) {
                    $this->rejectUndefinedFields($validator, $item, self::ITEM_FIELDS, "{$path}.{$index}.");
                }
            }

            // D-57：新しいリストなので、送ったグループの数がそのままリストのグループの数になる
            if (count($groups) > PackingListGroup::MAX_PER_LIST) {
                $validator->errors()->add('_form', __('validation.paste_items.group_limit'));
            }
            // V-51：項目は items と groups[].items を合わせて1〜200件
            $count = array_sum(array_map(count(...), $itemLists));
            if ($count === 0) {
                $validator->errors()->add('items', __('validation.paste_items.empty'));
            } elseif ($count > AiRequest::MAX_ITEMS) {
                $validator->errors()->add('items', __('validation.paste_items.max'));
            }
        }];
    }

    /**
     * C-03：定義していない項目（is_checked・check_mode など）は受け付けない。
     *
     * @param  list<string>  $fields
     */
    private function rejectUndefinedFields(Validator $validator, mixed $value, array $fields, string $path = ''): void
    {
        // 配列でないものは rules で断る
        if (! is_array($value)) {
            return;
        }

        foreach (array_diff(array_keys($value), $fields) as $field) {
            $validator->errors()->add($path.$field, __('validation.undefined_field'));
        }
    }
}
