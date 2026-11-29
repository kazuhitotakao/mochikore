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
     * D-130：チェックした人として表示名を出してよい人（利用者のID → 表示名）。null なら checked_by を返さない。
     *
     * @var Collection<int, string>|null
     */
    private ?Collection $checkerNames = null;

    /**
     * D-130：チェックを変える応答（API-11・37）だけ、checked_by も返す。リストは loadCheckers() で読み込んでおく。
     * ほかの応答はチェックを変えないので返さず、画面が前の値を残す。
     */
    public function withCheckers(PackingList $list): static
    {
        $this->checkerNames = self::checkerNames($list);

        return $this;
    }

    /**
     * D-130：メンバーがいる共同編集のリストの、今の所有者とメンバーの表示名。個人用のリストでは空。
     * 抜けた人・外された人は入らないので、その人のチェックには表示名を返さない。
     *
     * @return Collection<int, string>
     */
    public static function checkerNames(PackingList $list): Collection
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
        return $item->checked_by !== null && $names->has($item->checked_by)
            ? ['display_name' => $names->get($item->checked_by)]
            : null;
    }

    /**
     * Transform the resource into an array.
     *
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
            // D-122：最後にチェックを付けた日時（なければ null）。繰り返し利用のグループで「前回」として出す
            'last_checked_at' => $this->last_checked_at,
            'checked_by' => $this->when(
                $this->checkerNames !== null,
                fn () => self::checkedBy($this->resource, $this->checkerNames),
            ),
        ];
    }
}
