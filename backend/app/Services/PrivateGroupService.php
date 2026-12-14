<?php

namespace App\Services;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * D-236：共同編集のリストの「自分だけ」のグループ。ほかのメンバーにはグループ・中の項目・メモがあることも見せない。
 *
 * - 「自分だけ」のグループと中の項目だけを変えたときは、みんなの版（grouping_revision）と親の更新日時を変えず、
 *   本人だけの版（packing_list_private_revisions）を進める。ほかのメンバーの SC-09・SC-08 を止めず、一覧の順番（D-24）も動かさない。
 * - API が返す grouping_revision は、みんなの版と本人の版を足した値。どちらも減らないので、足した値が同じなら両方とも変わっていない。
 * - 「自分だけ」のグループを消すときは、中に残った項目（一時削除したものも）を完全に消す。
 *   グループを消すと DB（ON DELETE SET NULL）が項目を未分類（みんなで共有）へ移し、ほかのメンバーに見えてしまうため。
 */
class PrivateGroupService
{
    private const REVISIONS = 'packing_list_private_revisions';

    /**
     * この人に返す grouping_revision（みんなの版＋本人の版）。
     */
    public function revisionFor(PackingList $list, User $user): int
    {
        $private = DB::table(self::REVISIONS)
            ->where('packing_list_id', $list->id)
            ->where('user_id', $user->id)
            ->value('revision');

        return $list->grouping_revision + (int) $private;
    }

    /**
     * 構造を変えた後に、版を進める。親リストをロックした後で呼ぶ。
     * みんなに見える所（「みんなで共有」のグループ・未分類）が変わったときだけ、今までどおりみんなの版と更新日時を進める（D-24・D-59）。
     * 本人の「自分だけ」のグループの中だけが変わったときは、本人の版だけを進める。
     */
    public function recordChange(PackingList $locked, User $user, bool $sharedChanged): void
    {
        if ($sharedChanged) {
            // increment は updated_at も新しくするので、一覧の上に戻る（D-24）
            $locked->increment('grouping_revision');

            return;
        }

        DB::table(self::REVISIONS)->insertOrIgnore([
            'packing_list_id' => $locked->id,
            'user_id' => $user->id,
            'revision' => 0,
        ]);
        DB::table(self::REVISIONS)
            ->where('packing_list_id', $locked->id)
            ->where('user_id', $user->id)
            ->increment('revision');
    }

    /**
     * みんなに見える構造（「みんなで共有」のグループの順・名前・種類と、そこと未分類の項目の順・所属）。
     * 変える前と後で比べ、みんなの版を進めるかを決める。項目の番号そのものではなく、並びの順で比べる。
     *
     * @return array{0: list<array{int, string, string}>, 1: list<array{int, int|null}>}
     */
    public function sharedShape(PackingList $locked): array
    {
        $groups = $locked->groups()->shared()->orderBy('sort_order')->orderBy('id')->get(['id', 'name', 'check_mode'])
            ->map(fn (PackingListGroup $group) => [$group->id, $group->name, $group->check_mode->value])
            ->all();
        $items = $locked->items()->shared()->orderBy('sort_order')->orderBy('id')->get(['id', 'group_id'])
            ->map(fn (PackingListItem $item) => [$item->id, $item->group_id])
            ->all();

        return [$groups, $items];
    }

    /**
     * この人がこのリストに「自分だけ」のグループを持っているか。持っていなければ、今までどおりの版の進め方でよい。
     */
    public function hasPrivateGroups(PackingList $locked, User $user): bool
    {
        return $locked->groups()->where('private_user_id', $user->id)->exists();
    }

    /**
     * グループを消す。「自分だけ」のグループは、中に残った項目（一時削除したものも）を先に完全に消す。
     * 親リストをロックした後で呼ぶ。
     *
     * @param  Collection<int, PackingListGroup>  $groups
     */
    public function deleteGroups(Collection $groups): void
    {
        if ($groups->isEmpty()) {
            return;
        }

        $privateIds = $groups->filter(fn (PackingListGroup $group) => $group->isPrivate())->modelKeys();
        if ($privateIds !== []) {
            PackingListItem::withTrashed()->whereIn('group_id', $privateIds)->forceDelete();
        }
        PackingListGroup::whereKey($groups->modelKeys())->delete();
    }

    /**
     * API-59・60：外された・抜けた人の「自分だけ」のグループを、中の項目ごと消す（D-236、利用者が選んだ）。
     * リストのほかの内容・版・更新日時は変えない（ほかのメンバーには見えていなかったため）。
     */
    public function forgetMember(int $listId, int $userId): void
    {
        $this->deleteGroups(PackingListGroup::where('packing_list_id', $listId)->where('private_user_id', $userId)->get());
        DB::table(self::REVISIONS)->where('packing_list_id', $listId)->where('user_id', $userId)->delete();
    }

    /**
     * API-22：退会する人の「自分だけ」のグループの項目を消す。グループと本人の版は、users の削除で DB（CASCADE）が消す。
     * 項目を先に消さないと、グループの削除で未分類（みんなで共有）へ移ってしまう。
     */
    public function forgetUser(User $user): void
    {
        $groupIds = PackingListGroup::where('private_user_id', $user->id)->pluck('id')->all();
        if ($groupIds !== []) {
            PackingListItem::withTrashed()->whereIn('group_id', $groupIds)->forceDelete();
        }
    }

    /**
     * グループの並び順を書き直す（API-30・36）。$visibleOrder はこの人に見えるグループの新しい順。
     * 見えないグループ（ほかのメンバーの「自分だけ」）は、その前にあった「みんなで共有」のグループのすぐ後ろに付いていく。
     * 持ち主から見た「みんなで共有」のグループとの並びが、ほかの人の並べ替えで崩れないようにするため。
     * その「みんなで共有」のグループが消えたときは、さらに前の残るグループの後ろ（なければ先頭）へ付ける。
     *
     * @param  Collection<int, PackingListGroup>  $before  変える前の全グループ（表示順）
     * @param  list<int>  $visibleOrder
     * @param  list<int>  $sharedAfter  変えた後に「みんなで共有」のグループのID
     */
    public function writeGroupOrder(PackingList $locked, User $user, Collection $before, array $visibleOrder, array $sharedAfter): void
    {
        $shared = array_flip($sharedAfter);
        $anchor = 0;
        $anchored = [];
        foreach ($before as $group) {
            if (! $group->isVisibleTo($user)) {
                $anchored[$anchor][] = $group->id;
            } elseif (isset($shared[$group->id])) {
                $anchor = $group->id;
            }
        }

        $order = $anchored[0] ?? [];
        foreach ($visibleOrder as $id) {
            $order[] = $id;
            array_push($order, ...($anchored[$id] ?? []));
        }

        // グループは「みんなで共有」20個と、人ごとの「自分だけ」20個までなので、1件ずつ更新する
        $current = $locked->groups()->pluck('sort_order', 'id');
        foreach ($order as $index => $id) {
            if ($current[$id] !== $index) {
                $locked->groups()->whereKey($id)->update(['sort_order' => $index]);
            }
        }
    }
}
