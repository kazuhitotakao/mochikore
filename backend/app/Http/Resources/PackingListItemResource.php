<?php

namespace App\Http\Resources;

use App\Models\PackingList;
use App\Models\PackingListItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * 持ち物1件。API-10・11・25・37・45・64 の応答で、画面はこの値で表示を更新する（D-71）。
 */
class PackingListItemResource extends JsonResource
{
    /**
     * D-130・D-223：チェックした人・追加・変えた人として表示名を出してよい人（利用者のID → 表示名）。
     * null なら checked_by・edited_by を返さない。
     *
     * @var Collection<int, string>|null
     */
    private ?Collection $memberNames = null;

    /**
     * D-130・D-223：チェックを変える応答（API-11・37）と、項目を足す・名前やメモを変える応答（API-10・11・34・74・76）だけ、
     * checked_by・edited_by も返す。リストは loadMemberNames() で読み込んでおく。
     * ほかの応答はどちらも変えないので返さず、画面が前の値を残す。
     */
    public function withMemberNames(PackingList $list): static
    {
        $this->memberNames = self::memberNames($list);

        return $this;
    }

    /**
     * D-130・D-223：メンバーがいる共同編集のリストの、今の所有者とメンバーの表示名。個人用のリストでは空。
     * 抜けた人・外された人は入らないので、その人のチェック・追加・変更には表示名を返さない。
     *
     * @return Collection<int, string>
     */
    public static function memberNames(PackingList $list): Collection
    {
        return $list->members_count > 0
            ? collect([$list->user])->merge($list->members->pluck('user'))->pluck('display_name', 'id')
            : collect();
    }

    /**
     * D-130：最後にチェックを付けた人（last_checked_at と組）。外しても残し、繰り返し利用の「前回」に添える。
     * 利用者のIDは返さない（D-119）。
     *
     * @param  Collection<int, string>  $names
     * @return array{display_name: string}|null
     */
    public static function checkedBy(PackingListItem $item, Collection $names): ?array
    {
        return self::nameOf($item->checked_by, $names);
    }

    /**
     * D-223：最後に追加した人・名前かメモを変えた人。チェックしていない持ち物の行に出す。
     * 利用者のIDは返さない（D-119）。
     *
     * @param  Collection<int, string>  $names
     * @return array{display_name: string}|null
     */
    public static function editedBy(PackingListItem $item, Collection $names): ?array
    {
        return self::nameOf($item->edited_by, $names);
    }

    /**
     * @param  Collection<int, string>  $names
     * @return array{display_name: string}|null
     */
    private static function nameOf(?int $userId, Collection $names): ?array
    {
        return $userId !== null && $names->has($userId)
            ? ['display_name' => $names->get($userId)]
            : null;
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            // D-141：補足のメモ（なければ null）
            'memo' => $this->memo,
            'group_id' => $this->group_id,
            'sort_order' => $this->sort_order,
            'is_checked' => $this->is_checked,
            'is_repeating' => (bool) $this->is_repeating,
            // D-250：非表示にした項目か（グループの非表示は groups の is_hidden）
            'is_hidden' => (bool) $this->is_hidden,
            // D-122：最後にチェックを付けた日時（なければ null）。繰り返し利用の項目で「前回」として出す
            'last_checked_at' => $this->last_checked_at,
            'checked_by' => $this->when(
                $this->memberNames !== null,
                fn () => self::checkedBy($this->resource, $this->memberNames),
            ),
            'edited_by' => $this->when(
                $this->memberNames !== null,
                fn () => self::editedBy($this->resource, $this->memberNames),
            ),
        ];
    }
}
