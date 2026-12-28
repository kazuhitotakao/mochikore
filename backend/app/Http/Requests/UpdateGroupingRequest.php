<?php

namespace App\Http\Requests;

use App\Enums\GroupCheckMode;
use App\Models\PackingListGroup;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateGroupingRequest extends FormRequest
{
    use NormalizesListText;

    // C-02：JSON の整数は安全整数の範囲まで
    private const MAX_SAFE_INTEGER = 9007199254740991;

    // 下書きの識別に使う key（グループ・新しい項目）。DBには保存しない
    private const DRAFT_KEY = '/\A[A-Za-z0-9_-]{1,64}\z/';

    /** @var list<string>|null */
    private ?array $newItemKeys = null;

    public function authorize(): bool
    {
        return true;
    }

    /**
     * 06_API一覧「グループ整理のAPI仕様」：ここでは基本の型・必須条件だけを確かめる。
     * グループIDがこのリストのものか・全有効持ち物が1件ずつそろっているかは、
     * 親リストをロックして revision を比べた後に GroupingService で確かめる。
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            // V-13
            'base_revision' => ['bail', 'required', 'integer:strict', 'min:0', 'max:'.self::MAX_SAFE_INTEGER],

            // V-14：0〜20グループ。配列の順が見出しの順（sort_order は0から）
            'groups' => ['bail', 'present', 'array', 'list', 'max:'.PackingListGroup::MAX_PER_LIST],
            'groups.*' => ['bail', 'required', 'array'],
            // key は下書きの識別だけに使い、DBには保存しない
            'groups.*.key' => ['bail', 'required', 'string', 'regex:'.self::DRAFT_KEY, 'distinct:strict'],
            // 既存のグループはID、新しいグループは null
            'groups.*.id' => ['bail', 'present', 'nullable', 'integer:strict', 'min:1', 'distinct:strict'],
            // D-57：前後空白を削った後で1〜100文字。予約名「未分類」と、同じリストの中の同名（完全一致）は使えない。
            // 照合順序（utf8mb4_unicode_ci）に頼らず、送られた名前どうしを PHP で比べる（distinct:strict）
            'groups.*.name' => [
                'bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB,
                Rule::notIn([PackingListGroup::RESERVED_NAME]), 'distinct:strict',
            ],
            // V-29・D-122：グループごとのチェックの動き。SC-09 の下書きは全グループの設定を持つので、必ず送る
            'groups.*.check_mode' => ['bail', 'required', 'string', Rule::in(GroupCheckMode::values())],
            // D-282：「自分だけ」のグループはやめた。開いたままの旧画面のために false だけを受け取り、使わない。
            // true は、非公開のつもりの内容をみんなに見せないよう入力エラーにする
            'groups.*.is_private' => ['bail', 'sometimes', 'boolean:strict', 'declined'],

            // 全有効持ち物を1件ずつ。group_key が null なら未分類
            'assignments' => ['bail', 'present', 'array', 'list'],
            'assignments.*' => ['bail', 'required', 'array'],
            'assignments.*.item_id' => ['bail', 'required', 'integer:strict', 'min:1', 'distinct:strict'],
            'assignments.*.group_key' => ['bail', 'present', 'nullable', 'string', Rule::in($this->groupKeys())],
            // D-295：未分類の項目を、どのグループのすぐ上に置くか。null はいちばん下、省略は今のまま（開いたままの旧画面も保存できる）
            'assignments.*.above_group_key' => ['bail', 'sometimes', 'nullable', 'string', Rule::in($this->groupKeys())],

            // D-183：グループ整理で足した項目。数字のIDはまだないので key で示し、group_key が null なら未分類。
            // 1リストの安全上限・1時間の件数（D-97）は、親リストをロックした後に GroupingService で確かめる
            'new_items' => ['bail', 'sometimes', 'array', 'list'],
            'new_items.*' => ['bail', 'required', 'array'],
            'new_items.*.key' => ['bail', 'required', 'string', 'regex:'.self::DRAFT_KEY, 'distinct:strict'],
            // V-08：項目名は追加（API-10）と同じ。同じ名前も別の項目として足す（D-29）
            'new_items.*.name' => ['bail', 'required', 'string', 'max:100', 'not_regex:'.self::LINE_BREAK_OR_TAB],
            'new_items.*.group_key' => ['bail', 'present', 'nullable', 'string', Rule::in($this->groupKeys())],
            'new_items.*.above_group_key' => ['bail', 'sometimes', 'nullable', 'string', Rule::in($this->groupKeys())],

            // D-186：グループ整理で消した項目。今ある項目のIDで送り、assignments・item_ids には入れない。
            // このリストの削除していない項目か・所属と重ならないかは、親リストをロックした後に GroupingService で確かめる
            'deleted_item_ids' => ['bail', 'sometimes', 'array', 'list'],
            'deleted_item_ids.*' => ['bail', 'integer:strict', 'min:1', 'distinct:strict'],

            // V-10・D-180：項目の順番。送ったら、削除していない持ち物すべてを新しい順に1回ずつ（API-19 と同じ条件・文）。
            // 省略したときは順番を変えない（D-180 より前の画面が開いたままでも保存できるように）。
            // D-183：新しい項目を足すときは、その置き場所を決めるので必ず送り、新しい項目は key で入れる
            'item_ids' => ['bail', 'required_with:new_items', 'array', 'list'],
            'item_ids.*' => ['bail', $this->itemIdOrNewKey(...), 'distinct:strict'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function attributes(): array
    {
        return [
            'groups.*.name' => __('validation.grouping.name_attribute'),
            'new_items.*.name' => __('validation.attributes.name'),
        ];
    }

    /**
     * V-29：チェックの動きは、省略・型違い・定義外の値のどれでも同じ文にする。
     * D-183：新しい項目の構造（key・所属）の違反は、画面に入力欄がないので読み直しを案内する（V-14）。
     * D-186：消した項目の違反も、同じく読み直しを案内する。
     * lang の custom の * は階層をまたいで new_items.0.name にも当たるので、ここに書く（ここの * は1階層だけに当たる）。
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        $reload = __('validation.grouping.reload');

        return [
            'groups.*.check_mode.required' => __('validation.check_mode'),
            'groups.*.check_mode.string' => __('validation.check_mode'),
            'groups.*.check_mode.in' => __('validation.check_mode'),
            'groups.*.is_private.boolean' => __('validation.private_group.boolean'),
            'groups.*.is_private.declined' => __('validation.private_group.retired'),
            'new_items.array' => $reload,
            'new_items.list' => $reload,
            'new_items.*.required' => $reload,
            'new_items.*.array' => $reload,
            'new_items.*.key.required' => $reload,
            'new_items.*.key.string' => $reload,
            'new_items.*.key.regex' => $reload,
            'new_items.*.key.distinct' => $reload,
            'new_items.*.group_key.present' => $reload,
            'new_items.*.group_key.string' => $reload,
            'new_items.*.group_key.in' => $reload,
            'new_items.*.above_group_key.string' => $reload,
            'new_items.*.above_group_key.in' => $reload,
            'deleted_item_ids.array' => $reload,
            'deleted_item_ids.list' => $reload,
            'deleted_item_ids.*.integer' => $reload,
            'deleted_item_ids.*.min' => $reload,
            'deleted_item_ids.*.distinct' => $reload,
            'item_ids.required_with' => __('validation.custom.item_ids.list'),
        ];
    }

    /**
     * V-10・D-183：項目の順番の1件は、今ある項目のID（正の整数）か、new_items の key（文字）。
     *
     * @param  Closure(string): void  $fail
     */
    private function itemIdOrNewKey(string $attribute, mixed $value, Closure $fail): void
    {
        $valid = is_int($value)
            ? $value >= 1
            : is_string($value) && in_array($value, $this->newItemKeys(), true);
        if (! $valid) {
            $fail(__('validation.custom.item_ids.list'));
        }
    }

    /**
     * 送られた new_items の key。item_ids の1件ごとに使うので、1回だけ作る。
     *
     * @return list<string>
     */
    private function newItemKeys(): array
    {
        if ($this->newItemKeys !== null) {
            return $this->newItemKeys;
        }

        $items = $this->input('new_items');

        return $this->newItemKeys = ! is_array($items) ? [] : array_values(array_filter(
            array_map(fn ($item) => is_array($item) ? ($item['key'] ?? null) : null, $items),
            'is_string',
        ));
    }

    /**
     * 送られた groups の key。所属先がこの中にあるかを確かめる。
     *
     * @return list<string>
     */
    private function groupKeys(): array
    {
        $groups = $this->input('groups');
        if (! is_array($groups)) {
            return [];
        }

        return array_values(array_filter(
            array_map(fn ($group) => is_array($group) ? ($group['key'] ?? null) : null, $groups),
            'is_string',
        ));
    }
}
