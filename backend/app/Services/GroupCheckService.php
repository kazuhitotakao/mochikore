<?php

namespace App\Services;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class GroupCheckService
{
    public function setCheck(PackingListGroup $group, bool $checked): void
    {
        DB::transaction(function () use ($group, $checked) {
            // D-106：所属変更・復元と同じ親をロックし、0件かを確かめ直す。
            // D-250：非表示の項目だけが入ったグループは、画面では空のグループとして見えるので、空として扱う
            $list = PackingList::whereKey($group->packing_list_id)->lockForUpdate()->firstOrFail();
            $target = $list->groups()->whereKey($group->id)->firstOrFail();
            if ($list->items()->where('group_id', $target->id)->where('is_hidden', false)->exists()) {
                throw ValidationException::withMessages([
                    'is_checked' => [__('validation.empty_group.has_items')],
                ]);
            }

            // D-25：チェックだけでは親の日時・revisionを変えない。
            $target->update(['is_checked' => $checked]);
        });
    }

    public function resetChecks(User $user, PackingList $list): void
    {
        DB::transaction(function () use ($user, $list) {
            // D-106：持ち物と空グループを別々のタイミングで解除しない。
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            // D-122・D-130：前回の日時と付けた人は残す（行の「前回」とチェックの履歴に出す、D-264）。
            // D-236：ほかのメンバーの「自分だけ」のグループと中の項目は、この人の画面にないので外さない
            // D-245：全部外すのは次に使う準備なので、1件ずつ外した日時も消し、この後のチェックは新しく記録する
            $locked->items()->visibleTo($user)
                ->where(fn (Builder $query) => $query->where('is_checked', true)->orWhereNotNull('unchecked_at'))
                ->update(['is_checked' => false, 'unchecked_at' => null]);
            $locked->groups()->visibleTo($user)->where('is_checked', true)->update(['is_checked' => false]);
        });
    }
}
