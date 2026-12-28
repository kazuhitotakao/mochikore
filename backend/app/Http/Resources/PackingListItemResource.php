<?php

namespace App\Http\Resources;

use App\Models\PackingList;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * 持ち物1件。API-10・11・25・37・45・64 の応答で、画面はこの値で表示を更新する（D-71）。
 */
class PackingListItemResource extends JsonResource
{
    /**
     * D-130・D-223：チェックした人・追加・変えた人として表示名を出してよい人（利用者のID → 表示名と色の番号）。
     * null なら checked_by・edited_by を返さない。
     *
     * @var Collection<int, array{display_name: string, color: int}>|null
     */
    private ?Collection $memberNames = null;

    /**
     * D-278：項目のID → 普段の購入間隔。null なら purchase_interval_days を返さない。
     *
     * @var Collection<int, float>|null
     */
    private ?Collection $purchaseIntervals = null;

    /** D-293：項目が入っているグループが隠れているか。null なら is_group_hidden を返さない */
    private ?bool $groupHidden = null;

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
     * D-278：チェックを変える応答（API-11・37）だけ、普段の購入間隔（PurchaseIntervalService::forItems）も返す。
     * チェックで履歴が増減すると間隔も変わるので、画面が読み直さずに新しい値へ替えられるようにする。
     * ほかの応答は履歴を変えないので返さず、画面が前の値を残す（withMemberNames と同じ）。
     *
     * @param  Collection<int, float>  $intervals
     */
    public function withPurchaseIntervals(Collection $intervals): static
    {
        $this->purchaseIntervals = $intervals;

        return $this;
    }

    /**
     * D-293：隠したグループの中から戻した項目の取り消し（API-11 の reopened_group）の応答だけ、グループが隠れているかも返す。
     * グループごと隠した状態へ戻すと、項目そのものの is_hidden は false に戻るので、画面が「取り消せなかった」と見分けられるようにする。
     */
    public function withGroupHidden(bool $hidden): static
    {
        $this->groupHidden = $hidden;

        return $this;
    }

    /**
     * D-130・D-223：メンバーがいる共同編集のリストの、今の所有者とメンバーの表示名。個人用のリストでは空。
     * 抜けた人・外された人は入らないので、その人のチェック・追加・変更には表示名を返さない。
     * D-266：表示名に添える丸の色の番号（color）も一緒に返す。
     *
     * @return Collection<int, array{display_name: string, color: int}>
     */
    public static function memberNames(PackingList $list): Collection
    {
        if ($list->members_count === 0) {
            return collect();
        }

        // D-268：リスト名の下にもこの順で並べる（所有者が先、あとは参加した順）
        $people = collect([$list->user])->merge($list->members->sortBy('id')->pluck('user'));
        $colors = self::memberColors($people->pluck('id'));

        return $people->mapWithKeys(fn (User $user) => [
            $user->id => ['display_name' => $user->display_name, 'color' => $colors[$user->id]],
        ]);
    }

    /**
     * D-266（利用者が案から選んだ）：人ごとの色の番号（0 から PackingList::MEMBER_COLORS - 1）。
     * 色は人に付ける：利用者ごとに決まった番号から始め、同じリストの中で重なったら空いている次の番号へずらす。
     * ずらす順番を利用者のIDの小さい順にそろえるので、同じ顔ぶれなら所有者が誰でも・どのリストでも同じ色になる
     * （まとめ表示で並べても、同じ人が同じ色）。色の数より人が多いリストでは、あとの人から重なる。
     * 番号だけを返し、利用者のIDは返さない（D-119）。
     *
     * @param  Collection<int, int>  $userIds
     * @return array<int, int> 利用者のID → 色の番号
     */
    public static function memberColors(Collection $userIds): array
    {
        $colors = [];
        $taken = [];
        foreach ($userIds->sort() as $userId) {
            $color = $userId % PackingList::MEMBER_COLORS;
            while (count($taken) < PackingList::MEMBER_COLORS && isset($taken[$color])) {
                $color = ($color + 1) % PackingList::MEMBER_COLORS;
            }
            $taken[$color] = true;
            $colors[$userId] = $color;
        }

        return $colors;
    }

    /**
     * D-130：最後にチェックを付けた人（last_checked_at と組）。外しても残す（チェック済みの行・チェックの履歴に出す、D-266）。
     * 利用者のIDは返さない（D-119）。
     *
     * @param  Collection<int, array{display_name: string, color: int}>  $names
     * @return array{display_name: string, color: int}|null
     */
    public static function checkedBy(PackingListItem $item, Collection $names): ?array
    {
        return self::nameOf($item->checked_by, $names);
    }

    /**
     * D-223：最後に追加した人・名前かメモを変えた人。チェックしていない持ち物の行に出す。
     * 利用者のIDは返さない（D-119）。
     *
     * @param  Collection<int, array{display_name: string, color: int}>  $names
     * @return array{display_name: string, color: int}|null
     */
    public static function editedBy(PackingListItem $item, Collection $names): ?array
    {
        return self::nameOf($item->edited_by, $names);
    }

    /**
     * 表示名を出してよい人（今の所有者・メンバー）なら、表示名と色の番号。それ以外は null。
     * チェックの履歴（PackingListItemCheckResource）も同じ形で返す。
     *
     * @param  Collection<int, array{display_name: string, color: int}>  $names
     * @return array{display_name: string, color: int}|null
     */
    public static function nameOf(?int $userId, Collection $names): ?array
    {
        return $userId !== null ? $names->get($userId) : null;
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
            // D-295：未分類の項目の置き場所。どのグループのすぐ上か（null は全部のグループの下・グループの中の項目）
            'above_group_id' => $this->above_group_id,
            'sort_order' => $this->sort_order,
            'is_checked' => $this->is_checked,
            // D-250：隠した項目か（グループを隠したかは groups の is_hidden）
            'is_hidden' => (bool) $this->is_hidden,
            // D-293：API-11 で再表示したグループの取り消しを頼まれたときだけ。項目が入っているグループが隠れているか
            'is_group_hidden' => $this->when($this->groupHidden !== null, fn () => $this->groupHidden),
            // D-122・D-264：最後にチェックを付けた日時（なければ null）。すべての項目の行に「前回」として出す
            'last_checked_at' => $this->last_checked_at,
            // D-270：その1つ前にチェックを付けた日時（なければ null）。あれば2回以上チェックしているので、「いつもの」（SC-08）に出す
            'previous_checked_at' => $this->previous_checked_at,
            'purchase_interval_days' => $this->when(
                $this->purchaseIntervals !== null,
                fn () => $this->purchaseIntervals->get($this->id),
            ),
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
