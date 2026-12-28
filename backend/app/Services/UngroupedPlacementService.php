<?php

namespace App\Services;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * D-295（利用者が案から選んだ）：未分類の項目は、グループの間・いちばん上にも置ける。
 * 置き場所は「どのグループのすぐ上か」（above_group_id。null は全部のグループの下）で持ち、同じ場所の中は全体の順番（sort_order）で並べる。
 * グループの中の項目の above_group_id は、いつも null にそろえる。
 */
class UngroupedPlacementService
{
    /**
     * グループを消す前に、その上に置いた項目を、残る次のグループの上（なければいちばん下）へ付け替える。
     * 見た目の順は変わらない。一時削除の項目も、戻したときに同じ所へ戻るよう付け替える。
     * 親リストをロックした中で、グループの順番を変える前・消す前に呼ぶ。
     *
     * @param  list<int>  $removedGroupIds
     */
    public function releaseGroups(PackingList $locked, array $removedGroupIds): void
    {
        $placed = $locked->items()->withTrashed()->whereIn('above_group_id', $removedGroupIds);
        if ($removedGroupIds === [] || ! $placed->exists()) {
            return;
        }

        $next = null;
        foreach ($this->groupIds($locked)->reverse() as $groupId) {
            if (in_array($groupId, $removedGroupIds, true)) {
                $locked->items()->withTrashed()->where('above_group_id', $groupId)->update(['above_group_id' => $next]);
            } else {
                $next = $groupId;
            }
        }
    }

    /**
     * 未分類の項目の番号（sort_order）を、画面の上から下への順にそろえる。番号の集まりは変えず、未分類の中で入れ替えるだけ。
     * そろえておくと、間のグループが消えた・隠れたときに置き場所が1つにまとまっても、項目の順が入れ替わらない。
     * 親リストをロックした中で、グループの順番・項目の順番・置き場所を変えた後に呼ぶ。
     */
    public function arrange(PackingList $locked): void
    {
        if (! $locked->items()->whereNotNull('above_group_id')->exists()) {
            return;
        }

        $positions = $this->groupIds($locked)->flip();
        $current = $locked->items()->whereNull('group_id')->orderBy('sort_order')->orderBy('id')
            ->get(['id', 'above_group_id', 'sort_order']);
        $cases = $current
            ->sortBy(fn (PackingListItem $item) => $item->above_group_id === null ? PHP_INT_MAX : $positions[$item->above_group_id])
            ->values()
            ->map(fn (PackingListItem $item, int $index) => ['id' => $item->id, 'from' => $item->sort_order, 'to' => $current[$index]->sort_order])
            ->filter(fn (array $case) => $case['from'] !== $case['to']);
        if ($cases->isEmpty()) {
            return;
        }

        // DB から読んだ整数なので、そのまま式に入れる（PackingListItemService::writeOrder と同じ）
        $expression = $cases->map(fn (array $case) => "WHEN {$case['id']} THEN {$case['to']}")->implode(' ');
        $locked->items()->whereKey($cases->pluck('id')->all())->update(['sort_order' => DB::raw("CASE id {$expression} END")]);
    }

    /**
     * D-250：隠したグループを出さない公開・限定公開のために、読んだ項目の置き場所を、次に見えるグループの上（なければいちばん下）に直す。
     * 読んだ値を直すだけで、元のリストには保存しない。
     *
     * @param  Collection<int, PackingListItem>  $items
     */
    public function withoutHiddenGroups(PackingList $list, Collection $items): void
    {
        if ($items->every(fn (PackingListItem $item) => $item->above_group_id === null)) {
            return;
        }

        $shownIds = [];
        $next = null;
        $groups = $list->groups()->orderBy('sort_order')->orderBy('id')->get(['id', 'is_hidden']);
        foreach ($groups->reverse() as $group) {
            /** @var PackingListGroup $group */
            $next = $group->is_hidden ? $next : $group->id;
            $shownIds[$group->id] = $next;
        }
        foreach ($items as $item) {
            if ($item->above_group_id !== null) {
                $item->above_group_id = $shownIds[$item->above_group_id];
            }
        }
    }

    /**
     * @return Collection<int, int> 表示順のグループID
     */
    private function groupIds(PackingList $locked): Collection
    {
        return $locked->groups()->orderBy('sort_order')->orderBy('id')->pluck('id');
    }
}
