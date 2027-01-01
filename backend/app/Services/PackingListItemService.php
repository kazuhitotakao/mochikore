<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Enums\GroupCheckMode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use App\Models\SavedGroupItem;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * 持ち物の追加・変更・削除・復元・並べ替え・一括追加。D-59：持ち物の構造を変える処理（追加・削除・復元・並べ替え・一括追加）は、親リストの行をロックして
 * grouping_revision を増やす。チェックと名前の変更は構造を変えないので増やさない。
 */
class PackingListItemService
{
    public function __construct(
        private ItemAdditionLimiter $additionLimiter,
        private CheckHistoryService $checkHistory,
        private UngroupedPlacementService $placements,
    ) {}

    /**
     * API-10 持ち物の追加。D-241：位置が指定されたときだけ同じグループ内へ挿入する。
     *
     * @param  array{group_id: int, item_id: int}|null  $position
     */
    public function add(User $user, PackingList $list, string $name, ?string $memo = null, ?array $position = null): PackingListItem
    {
        // D-97・D-119：持ち物を増やすので、足した本人（所有者か共同編集のメンバー）の1時間の件数に数える
        return $this->additionLimiter->attempt($user->id, 1, fn () => DB::transaction(function () use ($user, $list, $name, $memo, $position) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            $this->ensureRoom($locked, 1);

            $anchor = $position === null ? null : $this->makeRoomAfter($locked, $position);
            // 末尾に足す場合は削除済みの番号を詰めない（D-31）。
            $item = $locked->items()->make([
                'name' => $name,
                'memo' => $memo,
                'sort_order' => $anchor === null
                    ? (int) $locked->items()->max('sort_order') + 1
                    : $anchor->sort_order + 1,
            ]);
            $item->group_id = $anchor?->group_id;
            // D-223：足した本人を、最後に追加・変えた人にする
            $item->edited_by = $user->id;
            $item->save();

            // D-24・D-59：構造の変更なので revision を増やし、一覧の上に戻す（increment は updated_at も更新する）
            $locked->increment('grouping_revision');

            // DB の既定値を読み直す
            return $item->refresh();
        }));
    }

    /** @param array{group_id: int, item_id: int} $position */
    private function makeRoomAfter(PackingList $locked, array $position): PackingListItem
    {
        $groupItems = $locked->items()->where('group_id', $position['group_id']);
        $anchor = (clone $groupItems)->find($position['item_id']);
        if ($anchor === null) {
            throw ValidationException::withMessages([
                'insert_after' => [__('validation.item_insert_position')],
            ]);
        }

        // 同順の項目は ID 順なので、元の項目より後ろの同順の項目にも挿入する1件分の余白を作る。
        $groupItems->where(fn ($query) => $query->where('sort_order', '>', $anchor->sort_order)
            ->orWhere(fn ($same) => $same->where('sort_order', $anchor->sort_order)->where('id', '>', $anchor->id)))
            ->toBase()->increment('sort_order', 2);

        return $anchor;
    }

    /**
     * API-11 項目の名前・メモ・チェック・非表示の変更。
     * D-272：undo_reuse が true のチェックは、「戻す」（API-34 の item_ids）の取り消し。記録を変えずにチェック済みへ戻す。
     * D-285：再表示して戻した項目の取り消しは、undo_reuse と一緒に is_hidden: true も受け取り、隠した状態へ戻す。
     * D-293：隠したグループの中から戻した項目の取り消しは、API-34 が返した reopened_group も受け取り、
     * ほかに表示している項目がなければグループごと隠した状態へ戻す（hideReopenedGroup）。応答用に、今のグループも読んで返す。
     *
     * @param  array{name?: string, memo?: string|null, is_checked?: bool, is_hidden?: bool, undo_reuse?: bool, reopened_group?: array{id: int, was_checked: bool, item_ids: list<int>}|null}  $attributes
     */
    public function update(User $user, PackingListItem $item, array $attributes): PackingListItem
    {
        return DB::transaction(function () use ($user, $item, $attributes) {
            // API-38 が削除対象を確かめている間は、チェックを変えない。
            $list = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();
            abort_unless($list->isAccessibleBy($user), 404);
            $item = $list->items()->findOrFail($item->id);
            $item->setRelation('packingList', $list);

            $lastCheckedAt = $item->last_checked_at;
            $undoReuse = ($attributes['undo_reuse'] ?? false) === true;
            $reopenedGroup = $undoReuse ? ($attributes['reopened_group'] ?? null) : null;
            $undone = false;
            unset($attributes['undo_reuse'], $attributes['reopened_group']);
            if ($undoReuse) {
                // D-272：取り消せないときは、チェックを付けない（新しい購入として記録しない）。
                // 取り消せるときは、日時・付けた人・履歴を変えずにチェックだけ戻す。
                // D-285：隠した状態へ戻すのも、取り消せるときだけ（取り消せないときは、チェックも表示の状態も変えない）
                $undone = $this->canUndoReuse($user, $item, ($attributes['is_checked'] ?? false) === true);
                if (! $undone) {
                    unset($attributes['is_checked'], $attributes['is_hidden']);
                }
            } elseif (array_key_exists('is_checked', $attributes)) {
                $this->recordCheck($user, $item, $attributes['is_checked']);
            }
            $item->fill($attributes);
            $renamed = $item->isDirty(['name', 'memo']);
            // D-223：名前・メモが変わったときだけ、変えた本人を最後に追加・変えた人にする（チェック・同じ値の送り直しでは変えない）
            if ($renamed) {
                $item->edited_by = $user->id;
            }
            $item->save();

            // D-106・D-250：非表示の項目を戻すと、空に見えていたグループに項目が入るので、空のときのチェックの記録を外す
            if ($item->wasChanged('is_hidden') && ! $item->is_hidden && $item->group_id !== null) {
                $list->groups()->whereKey($item->group_id)->update(['is_checked' => false]);
            }

            // D-249・D-264：新しく付けたチェックを、すべての項目で履歴に残す。
            // 付けて1分以内に外した（押し間違いとして前の記録へ戻した、D-122）ときは、そのチェックの記録を消す
            if ($item->wasChanged('last_checked_at')) {
                if ($item->is_checked) {
                    $this->checkHistory->record([$item], $user->id);
                } elseif ($lastCheckedAt !== null) {
                    $this->checkHistory->forget($item, $lastCheckedAt);
                }
            }

            // D-24・D-25：名前・メモ（D-141）を変えたリストは一覧の上に戻す。チェックだけでは親の日時を変えない
            if ($renamed) {
                $list->touch();
            }

            if ($reopenedGroup !== null) {
                if ($undone && $item->is_hidden) {
                    $this->hideReopenedGroup($list, $item, $reopenedGroup);
                }
                // 画面は、グループごと隠したか（項目そのものの is_hidden は false に戻る）を、この応答で見分ける
                $item->load('group');
            }

            return $item;
        });
    }

    /**
     * D-122：チェックを付けた日時を覚える（D-264：すべての項目の行に「前回」として出す）。
     * 外しても日時は残す（チェックはこれからの予定、日時は過去の記録として分けて持つ）。
     * ただし付けてから1分以内に外したら、押し間違いとして付ける前の日時へ戻す。
     * 経過はサーバーの時刻で数え、共同編集でほかのメンバーが外したときも同じにする。
     * D-130：付けた人も日時と組で覚える。外しても残し（チェックの履歴に出す、D-266）、1分以内の戻しでは一緒に戻す。
     * D-245（利用者が案から選んだ）：外してから1分以内に付け直したら、外したのを取り消したとみなし、
     * 前の記録（日時と人）を残す（「3日前」が「今日」に変わらない）。経過の数え方は D-122 と同じ。
     * D-288：履歴を全部消したチェック済みの項目には残す記録がないので、すぐの付け直しも新しいチェックとして記録する。
     */
    private function recordCheck(User $user, PackingListItem $item, bool $checked): void
    {
        // 同じ状態の送り直しでは、日時を進めない
        if ($checked === $item->is_checked) {
            return;
        }

        $since = now()->subSeconds(PackingListItem::CHECK_CORRECTION_SECONDS);
        if ($checked) {
            if ($item->last_checked_at === null || ! $item->unchecked_at?->gte($since)) {
                $item->previous_checked_at = $item->last_checked_at;
                $item->previous_checked_by = $item->checked_by;
                $item->last_checked_at = now();
                $item->checked_by = $user->id;
            }
            $item->unchecked_at = null;
        } elseif ($item->last_checked_at?->gte($since)) {
            $item->last_checked_at = $item->previous_checked_at;
            $item->checked_by = $item->previous_checked_by;
            $item->previous_checked_at = null;
            $item->previous_checked_by = null;
            // 付け間違いを取り消しただけなので、この後の付け直しは新しいチェックとして記録する
            $item->unchecked_at = null;
        } else {
            $item->unchecked_at = now();
        }
    }

    /**
     * D-272（利用者が案から選んだ）：「戻す」（uncheckForReuse）を取り消せるか。戻した直後のままの項目だけを、
     * 記録を変えずにチェック済みへ戻す。戻した本人が、まだ外れたままの項目を取り消すときだけ。
     * ほかのメンバーが先に戻した・名前を変えた（edited_by が別の人）、1件ずつ外し直した（unchecked_at がある）、
     * すでにチェックされた、一度もチェックしていない項目は、何も変えない（ほかの人の操作を上書きしない）。
     * D-285：戻した後に隠された項目（D-293：グループごと隠されたものも）も、何も変えない。再表示だけを取り消す
     * （チェックは戻さない）ときは、チェックしたことがない項目でもよい（$restoresCheck が false）。
     */
    private function canUndoReuse(User $user, PackingListItem $item, bool $restoresCheck): bool
    {
        return ! $item->is_checked
            && ! $item->is_hidden
            && (! $restoresCheck || $item->last_checked_at !== null)
            && $item->unchecked_at === null
            && $item->edited_by === $user->id
            && ($item->group_id === null || ! $item->packingList->groups()->whereKey($item->group_id)->where('is_hidden', true)->exists());
    }

    /**
     * D-293（利用者の指示）：隠したグループの中から戻した項目を取り消した後、グループを追加する前の状態へ戻す。
     * グループの中に表示している項目が1つもなくなったときだけ隠す（一緒に戻した項目・ほかのメンバーが再表示した項目・
     * 足した項目が残っている間は、グループを隠さない）。グループを隠したら、個別には隠していなかった項目（$reopened の item_ids）の
     * 個別の印を外す（もともと個別に隠していた項目は、そのまま残す）。
     *
     * @param  array{id: int, was_checked: bool, item_ids: list<int>}  $reopened  API-34 が返した reopened_groups の1つ
     */
    private function hideReopenedGroup(PackingList $locked, PackingListItem $item, array $reopened): void
    {
        // 戻した後にほかのグループへ移した項目では、元のグループを変えない
        if ($item->group_id !== $reopened['id']) {
            return;
        }
        $group = $locked->groups()->whereKey($reopened['id'])->firstOrFail();
        if ($locked->items()->where('group_id', $group->id)->where('is_hidden', false)->exists()) {
            return;
        }

        $group->forceFill(['is_hidden' => true, 'is_checked' => $reopened['was_checked']])->save();
        $locked->items()->where('group_id', $group->id)->whereKey($reopened['item_ids'])->update(['is_hidden' => false]);
        $item->refresh();
    }

    /**
     * API-98 グループの中の隠した項目をまとめて再表示する（D-294、利用者が案から選んだ）。
     * 1件ずつ送ると途中で止まったときに一部だけ残るので、1回のトランザクションで変える。
     * 画面が見ていた項目（$itemIds）だけを変え、画面を開いた後にほかのメンバーが隠した項目は隠れたままにする。
     * ほかのメンバーが先に消した・ほかのグループへ移した項目は飛ばし、残りを再表示する（全体は断らない）。
     * グループごと隠されていたら、再表示しても見えないので何も変えない（ほかのメンバーの操作を残す）。
     * API-11 の再表示と同じく、チェック・履歴・所属・順番・版・更新日時は変えない。
     *
     * @param  list<int>  $itemIds
     * @return list<int> $itemIds のうち、今このグループに見えている項目（先に再表示されていた項目も入る）
     */
    public function unhideInGroup(User $user, PackingListGroup $group, array $itemIds): array
    {
        return DB::transaction(function () use ($user, $group, $itemIds) {
            $list = PackingList::whereKey($group->packing_list_id)->lockForUpdate()->firstOrFail();
            abort_unless($list->isAccessibleBy($user), 404);
            $group = $list->groups()->findOrFail($group->id);
            if ($group->is_hidden) {
                return [];
            }

            $items = fn () => $list->items()->where('group_id', $group->id)->whereKey($itemIds);
            if ($items()->where('is_hidden', true)->update(['is_hidden' => false]) > 0) {
                // D-106：空に見えていたグループに項目が入るので、空のときのチェックの記録を外す
                $group->forceFill(['is_checked' => false])->save();
            }

            return $items()->orderBy('sort_order')->orderBy('id')->pluck('id')->all();
        });
    }

    /**
     * API-97 チェックの履歴を1件消す（D-283、利用者の指示）。チェックだけの変更なので、版も親の更新日時も変えない（D-25）。
     * 消す履歴は行の番号で決める（日時・順番では決めない）。見つからなければ404（ほかの端末で先に消したときも）。
     * D-288（利用者の指示）：どの履歴を消しても、項目のチェックは変えない。なかったことにしたいチェックの履歴を消したのに、
     * 未チェックに戻って一覧に出てくると、またチェックが要り、新しい履歴が付くため。
     */
    public function deleteCheck(User $user, PackingListItem $item, int $checkId): PackingListItem
    {
        return DB::transaction(function () use ($user, $item, $checkId) {
            // チェック（API-11・37）と同じ親リストのロックで、同じ項目のチェック・ほかの履歴の削除と混ざらないようにする
            $list = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();
            abort_unless($list->isAccessibleBy($user), 404);
            $item = $list->items()->findOrFail($item->id);
            $item->setRelation('packingList', $list);

            $this->checkHistory->ensureRecorded($item);
            // ほかの項目・ほかのリストの履歴の番号は、ないものと同じ404
            $check = $item->checks()->findOrFail($checkId);

            $members = $list->members()->pluck('user_id');
            $memberIds = $members->isEmpty() ? $members : $members->push($list->user_id);
            if (! CheckHistoryService::canDelete($check, $user, $memberIds->toBase())) {
                throw ValidationException::withMessages(['_form' => [__('validation.check_history.not_yours')]]);
            }

            $latest = $this->checkHistory->latestOf($item)?->is($check) === true;
            $check->delete();
            $this->checkHistory->syncItem($item);
            if ($latest) {
                // D-245：外した時刻は消した履歴のものなので覚えない。この後のチェックは、すぐでも新しい購入として記録する
                $item->unchecked_at = null;
            }
            $item->save();

            return $item;
        });
    }

    /**
     * API-12 持ち物の削除。D-35：同じ内容画面の間は同じidのまま戻せるよう一時削除にする。
     * ほかの持ち物の番号は詰めない（D-31）。
     *
     * @return bool 親リストの is_public（D-136：削除しても公開内容は変わらない）
     */
    public function delete(PackingListItem $item): bool
    {
        return DB::transaction(function () use ($item) {
            $locked = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();

            // 同じ持ち物の削除が同時に届いても、2回目は削除済みとして404にし、revision を二重に増やさない
            $target = $locked->items()->whereKey($item->id)->first()
                ?? throw (new ModelNotFoundException)->setModel(PackingListItem::class);
            $target->delete();

            // updated_at も新しくなり、削除したリストは一覧の上に戻る（D-24）。
            // D-136：公開内容は写しなので、0件になっても自動で非公開にしない（D-51をやめた）
            $locked->increment('grouping_revision');

            return $locked->is_public;
        });
    }

    /**
     * API-38 選んだ持ち物とグループをまとめて削除する（F-26、D-100）。確認してから消すので、画面は戻す候補にしない。
     * 持ち物は1件ずつの削除と同じく一時削除（deleted_at）にし、定期処理で完全に消す（D-35）。
     * 選んだグループに画面で見えていなかった持ち物（別の端末で足したもの）は消さず、DB の SET NULL で未分類へ移る。
     *
     * @param  list<int>  $itemIds
     * @param  list<int>  $groupIds
     * @return bool 親リストの is_public（D-136：削除しても公開内容は変わらない）
     */
    public function bulkDelete(PackingList $list, array $itemIds, array $groupIds, bool $checkedOnly = false): bool
    {
        return DB::transaction(function () use ($list, $itemIds, $groupIds, $checkedOnly) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // V-20：ロックした後で、同じリストの削除していない持ち物と、同じリストのグループか確かめる。
            // 1件でも違えば、何も消さずに全体を拒否する
            $validGroups = $locked->groups()->whereKey($groupIds)->count() === count($groupIds);
            $items = $locked->items()->whereKey($itemIds);
            // D-265：画面の「チェック済みを削除」はなくした。開いたままの旧画面が送る checked_only だけを受け、
            // 確認画面を出した後でチェックが変わっても、未チェックの項目は削除しない。
            // D-264：繰り返し利用の設定（is_repeating）はもう使わないので、対象から外さない
            if ($checkedOnly) {
                // D-250：非表示の項目・非表示のグループの項目も、見えていないので消さない
                $items->shown()->where('is_checked', true);
            }
            $validItems = $items->count() === count($itemIds);
            if (! $validItems || ! $validGroups) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.bulk_delete.items')],
                ]);
            }

            if ($itemIds !== []) {
                // SoftDeletes の範囲で delete すると、deleted_at を入れる一時削除になる
                $locked->items()->whereKey($itemIds)->delete();
            }
            if ($groupIds !== []) {
                // D-295：消すグループの上に置いた項目は、次のグループの上へ付け替えて場所を変えない
                $this->placements->releaseGroups($locked, $groupIds);
                $locked->groups()->whereKey($groupIds)->delete();
                $this->placements->arrange($locked);
            }

            // updated_at も新しくなり、削除したリストは一覧の上に戻る（D-24・D-59）。
            // D-136：公開内容は写しなので、0件になっても自動で非公開にしない（D-51をやめた）
            $locked->increment('grouping_revision');

            return $locked->is_public;
        });
    }

    /**
     * API-25 削除した持ち物を戻す。D-35：同じ行を戻すので、id・名前・チェック状態は削除前のまま。
     * グループが消えていれば、DB（ON DELETE SET NULL）がすでに未分類にしている。
     */
    public function restore(User $user, PackingListItem $item): PackingListItem
    {
        $restore = fn () => DB::transaction(function () use ($item) {
            $locked = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();

            // ロックした後で読み直す。この間に完全に削除されていたら404
            $target = $locked->items()->withTrashed()->whereKey($item->id)->first()
                ?? throw (new ModelNotFoundException)->setModel(PackingListItem::class);

            // 応答が届かずに送り直されたときなど、すでに戻っていれば件数も revision も増やさずに成功にする
            if (! $target->trashed()) {
                return $target;
            }
            $this->ensureRoom($locked, 1);

            // D-31：番号が残っていれば元の位置。削除後に並べ替えて番号が空になっていれば一番下
            if ($target->sort_order === null) {
                $target->sort_order = (int) $locked->items()->max('sort_order') + 1;
            }
            $target->restore();
            if ($target->group_id !== null) {
                // D-106：持ち物が戻った後に、空だったときのチェックを復活させない。
                $locked->groups()->whereKey($target->group_id)->update(['is_checked' => false]);
            }
            $this->placements->arrange($locked);

            // 構造が変わったので revision を増やす。updated_at も新しくなり一覧の上に戻る（D-24・D-59）。
            // 公開内容（写し）は変えない（D-136）
            $locked->increment('grouping_revision');

            return $target;
        });

        // D-97・D-119：戻すと持ち物が1件増えるので、戻した本人の件数に数える。すでに戻っている（送り直し）ときは増えないので数えない
        return $item->trashed()
            ? $this->additionLimiter->attempt($user->id, 1, $restore)
            : $restore();
    }

    /**
     * API-19 並べ替えた順番を保存する。全体の sort_order を配列の順に振り直す。
     * チェックは変えない。所属は、別のグループ・未分類へ動かした1件（move）だけ変える（D-98）。
     * D-295：未分類の置き場所（どのグループのすぐ上か）が変わったときも move で送る。above_group_id の省略・null はいちばん下。
     *
     * @param  list<int>  $itemIds  同じリストの削除していない持ち物すべてのID（新しい順）
     * @param  array{item_id: int, group_id: int|null, above_group_id?: int|null}|null  $move
     */
    public function reorder(PackingList $list, array $itemIds, ?array $move = null): void
    {
        DB::transaction(function () use ($list, $itemIds, $move) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // V-10：ロックした後で、削除していない持ち物すべてを1回ずつ含むか確かめる。
            // 不足・他リスト・存在しない・削除済みのIDがあれば、何も変えずに全体を拒否する
            $activeIds = $locked->items()->pluck('id')->sort()->values()->all();
            $sentIds = collect($itemIds)->sort()->values()->all();
            if ($sentIds !== $activeIds) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.custom.item_ids.list')],
                ]);
            }

            // V-17：動かした持ち物は並べ替える持ち物の中にあり、移動先は同じリストのグループ（または未分類）だけ
            if ($move !== null) {
                $aboveGroupId = $move['above_group_id'] ?? null;
                // D-295：グループの中と、グループの上は同時に選べない。上に置くグループも同じリストのものだけ
                $targetGroupId = $move['group_id'] ?? $aboveGroupId;
                $validTarget = ($move['group_id'] === null || $aboveGroupId === null)
                    && ($targetGroupId === null || $locked->groups()->whereKey($targetGroupId)->exists());
                if (! in_array($move['item_id'], $itemIds, true) || ! $validTarget) {
                    throw ValidationException::withMessages([
                        'move' => [__('validation.custom.move.list')],
                    ]);
                }
                // group_id は Fillable に入れていないので、クエリで直接変える
                $locked->items()->whereKey($move['item_id'])->update([
                    'group_id' => $move['group_id'],
                    'above_group_id' => $aboveGroupId,
                ]);
                if ($move['group_id'] !== null) {
                    // D-106：グループに入ったら、中の持ち物からチェックを決める。
                    $locked->groups()->whereKey($move['group_id'])->update(['is_checked' => false]);
                }
            }

            $this->writeOrder($locked, $itemIds);
            $this->placements->arrange($locked);

            // D-24・D-59：並べ替えたリストは一覧の上に戻り、revision も増える
            $locked->increment('grouping_revision');
        });
    }

    /**
     * 全体の sort_order を配列の順に1から振り直す。並べ替え（API-19）とグループ整理（API-30、D-180）で共有する。
     * 親リストをロックし、全有効持ち物がそろっていると確かめた後で呼ぶ。
     *
     * @param  list<int>  $itemIds  同じリストの削除していない持ち物すべてのID（新しい順）
     */
    public function writeOrder(PackingList $locked, array $itemIds): void
    {
        if ($itemIds !== []) {
            // 1件ずつ更新せず、1回でまとめて更新する。IDは検証済みの整数なので、そのまま式に入れる
            $cases = collect($itemIds)
                ->map(fn (int $id, int $index) => 'WHEN '.$id.' THEN '.($index + 1))
                ->implode(' ');
            $locked->items()->whereKey($itemIds)->update([
                'sort_order' => DB::raw("CASE id {$cases} END"),
            ]);
        }

        // D-31：削除した後に並べ替えたら、削除済みの番号を空にして、戻すときは一番下に入れる
        $locked->items()->onlyTrashed()->update(['sort_order' => null]);
    }

    /**
     * API-37 選んだ持ち物をまとめてチェック・解除する（F-25、D-99）。SC-07 はグループの見出しのチェックで、
     * そのグループの全有効持ち物を送る。チェックだけなので構造は変えず、revision も親リストの更新日時も変えない（D-25）。
     * 画面が前回の日付を出せるよう、変えた後の持ち物を返す（D-122）。
     *
     * @param  list<int>  $itemIds
     * @return Collection<int, PackingListItem>
     */
    public function setChecks(User $user, PackingList $list, array $itemIds, bool $checked): Collection
    {
        return DB::transaction(function () use ($user, $list, $itemIds, $checked) {
            // D-249：今回付けた持ち物を確かめてから履歴に残すので、1件ずつのチェック（API-11）と同じく親リストをロックする
            // （同時に付けても、同じチェックを二重に記録しない）。チェックだけなので revision・更新日時は変えない（D-25）
            $list = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            // V-19：同じリストの削除していない持ち物だけ。1件でも違えば、何も変えずに全体を拒否する
            if ($list->items()->whereKey($itemIds)->count() !== count($itemIds)) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.bulk_check.items')],
                ]);
            }

            $newlyChecked = [];
            if ($checked) {
                $newlyChecked = $list->items()->whereKey($itemIds)->where('is_checked', false)->pluck('id')->all();
                // D-122：日時を進めるのは、状態が変わる持ち物だけ（1件ずつのチェック recordCheck と同じ決まり）。
                // MySQL は左から順に代入するので、今の日時を1つ前へ写してから、新しい日時を入れる
                $list->items()->whereKey($newlyChecked)->update([
                    'previous_checked_at' => DB::raw('last_checked_at'),
                    'last_checked_at' => now(),
                    // D-130：付けた人も同じ順で写す。今回付けた持ち物だけ付けた人にする（付いていた持ち物は前の人のまま）
                    'previous_checked_by' => DB::raw('checked_by'),
                    'checked_by' => $user->id,
                    'is_checked' => true,
                    // D-245：まとめて付けたときは、外してからの時間に関係なく新しいチェックとして記録する
                    'unchecked_at' => null,
                ]);
            } else {
                // D-122・D-130：グループ単位でまとめて外すときは、付けてからの時間に関係なく日時と付けた人を残す
                // （1分以内の押し間違いとして戻すのは、1件ずつ外したときだけ）。
                // D-245：まとめて外すのは次に使う準備なので、1件ずつ外した日時を消し、この後のチェックは新しく記録する
                $list->items()->whereKey($itemIds)->update(['is_checked' => false, 'unchecked_at' => null]);
            }

            $items = $list->items()->whereKey($itemIds)->orderBy('sort_order')->orderBy('id')->get();
            // D-249・D-264：今回付けた項目を履歴に残す（付いていた持ち物は記録しない）
            $this->checkHistory->record($items->whereIn('id', $newlyChecked), $user->id);

            return $items;
        });
    }

    /**
     * API-34 よく使う項目・よく使うグループから一括追加（F-22・F-28、D-68・D-172）。
     * 項目は選んだ順に、新しい持ち物として未チェック・未分類で末尾へ入れる。
     * グループは、同じ名前のグループがあればその最後へ中の項目を足し、なければ名前付きグループの最後に、
     * 覚えたグループの種類で作る（貼り付けてまとめて追加 API-74 と同じ決まり、D-161）。
     * 保存元の候補は変えない（名前を複製する、D-66）。全件を確かめてから入れ、途中だけ追加しない。
     * D-270：「いつもの」で選んだこのリストの持ち物（$itemIds）は、新しく作らずにチェックを外して戻す（uncheckForReuse）。
     *
     * @param  list<int>  $savedItemIds
     * @param  list<int>  $savedGroupIds
     * @param  list<int>  $itemIds
     * @param  list<string|null>  $seenCheckedAts  D-280：画面が見ていた、$itemIds の前回のチェックの日時（同じ順）。送らなければ []
     * @param  list<int>  $unhideItemIds  D-285：$itemIds のうち、画面が隠した項目と見ていて、再表示して戻す項目。送らなければ []
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>, unchecked_items: Collection<int, PackingListItem>, reused_items: list<array{id: int, was_checked: bool, was_hidden: bool}>, reopened_groups: list<array{id: int, was_checked: bool, item_ids: list<int>}>, hidden_item_ids: list<int>}
     */
    public function addFromSaved(PackingList $list, User $user, array $savedItemIds, array $savedGroupIds, array $itemIds, int $baseRevision, array $seenCheckedAts = [], array $unhideItemIds = []): array
    {
        // V-12：本人の、今ある候補だけ。他人の候補・削除済み・存在しない候補が1つでもあれば全体を拒否する。
        // D-97 で数える件数にグループの中の項目も入るので、数える前に読む（候補を変えられるのは本人だけ）
        $savedItems = $user->savedItems()->whereKey($savedItemIds)->get()->keyBy('id');
        if ($savedItems->count() !== count($savedItemIds)) {
            throw ValidationException::withMessages([
                'saved_item_ids' => [__('validation.custom.saved_item_ids.list')],
            ]);
        }
        $savedGroups = $user->savedGroups()->whereKey($savedGroupIds)->with('items')->get()->keyBy('id');
        if ($savedGroups->count() !== count($savedGroupIds)) {
            throw ValidationException::withMessages([
                'saved_group_ids' => [__('validation.custom.saved_item_ids.list')],
            ]);
        }

        // D-172：足す項目はチェックなし・メモなし。今あるグループに足すときも、そのグループの種類は変えない
        $items = array_map(fn (int $id) => ['name' => $savedItems[$id]->name, 'is_checked' => false], $savedItemIds);
        $groups = array_map(fn (int $id) => [
            'name' => $savedGroups[$id]->name,
            // D-248：リストのグループは normal だけで保存する（グループの種類は旧画面との互換用）
            'check_mode' => GroupCheckMode::Normal,
            'items' => $savedGroups[$id]->items
                // D-264：繰り返し利用の設定はもう使わないので、覚えていた設定は写さない
                ->map(fn (SavedGroupItem $item) => ['name' => $item->name, 'is_checked' => false])
                ->all(),
        ], $savedGroupIds);

        // D-97：足す項目の件数（グループの中も）を、足した本人の1時間の件数に数える。超えるときは1件も追加しない
        return $this->additionLimiter->attempt($user->id, $this->countItems($items, $groups), fn () => DB::transaction(function () use ($user, $list, $items, $groups, $itemIds, $baseRevision, $seenCheckedAts, $unhideItemIds) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            $adding = $items !== [] || $groups !== [];

            // V-13：パネルを開いた後にリストが変わっていたら上書きしない。応答が届かずに同じ値で送り直されたときも、
            // 前回の追加で revision が増えているので、ここで止まって二重に追加しない
            // D-270：チェックを外して戻すだけなら構造は変わらないので、ほかのメンバーの追加などで版が進んでいても断らない
            if ($adding && $locked->grouping_revision !== $baseRevision) {
                throw new ApiException(ApiErrorCode::GroupingConflict, 'リストが変更されています。読み直してください。');
            }

            $reused = $this->uncheckForReuse($locked, $user, $itemIds, $seenCheckedAts, $unhideItemIds);
            $result = $adding
                ? $this->insertWithGroups($user, $locked, $items, $groups)
                : ['grouping_revision' => $locked->grouping_revision, 'groups' => new Collection, 'items' => new Collection];

            return [
                ...$result,
                'unchecked_items' => $reused['items'],
                'reused_items' => $reused['reused'],
                'reopened_groups' => $reused['reopened'],
                'hidden_item_ids' => $reused['hidden'],
            ];
        }));
    }

    /**
     * API-101 写真から読み取って選んだ項目を足す（F-53、D-307・D-308）。親リストをロックした後に呼ぶ。
     * 新しい項目の足し方は貼り付け（API-74）、今ある項目（$itemIds）の戻し方は一括追加（API-34）と同じ。違いは次の2つだけ。
     * ・「くり返し使うリスト」（D-286）がオフなら、見えている項目は変えない（uncheckForReuse の $usesShownItems）。
     * ・同じ名前のグループが隠れていたら、再表示して足す。前からある項目は個別に隠したままにし、足した項目だけを見せる
     *   （API-34・74 は再表示しないので、足した項目も隠れる。D-250）。
     * どの項目を使い直し、どれを新しく足すかは画面が分けて送る。使えなかった項目の代わりに、新しい項目を足すことはしない。
     *
     * @param  list<array{name: string, is_checked: bool, memo?: string|null}>  $items
     * @param  list<array{name: string, check_mode: GroupCheckMode, items: list<array{name: string, is_checked: bool, memo?: string|null}>}>  $groups
     * @param  list<int>  $itemIds
     * @param  list<string|null>  $seenCheckedAts  $itemIds と同じ順。送らなければ []
     * @param  list<int>  $unhideItemIds
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>, unchecked_items: Collection<int, PackingListItem>, reused_items: list<array{id: int, was_checked: bool, was_hidden: bool}>, reopened_groups: list<array{id: int, was_checked: bool, item_ids: list<int>}>, hidden_item_ids: list<int>}
     */
    public function addFromPhoto(User $user, PackingList $locked, array $items, array $groups, array $itemIds, array $seenCheckedAts, array $unhideItemIds): array
    {
        $reused = $this->uncheckForReuse($locked, $user, $itemIds, $seenCheckedAts, $unhideItemIds, $locked->isRecurring());

        // 今ある項目を戻すために上で再表示したグループは、もう隠れていないので、ここでは選ばれない（戻した項目を隠し直さない）
        $names = array_column($groups, 'name');
        $reopened = $this->reopenGroups(
            $locked,
            $locked->groups()->where('is_hidden', true)->get()
                ->filter(fn (PackingListGroup $group) => in_array($group->name, $names, true)),
            [],
        );
        $result = $items !== [] || $groups !== []
            ? $this->insertWithGroups($user, $locked, $items, $groups)
            : ['grouping_revision' => $locked->grouping_revision, 'groups' => new Collection, 'items' => new Collection];

        return [
            ...$result,
            // 戻さなかった項目も、グループの再表示で個別に隠れることがあるので、そのときは読み直す
            'unchecked_items' => $reopened === [] ? $reused['items'] : $reused['items']->fresh(),
            'reused_items' => $reused['reused'],
            'reopened_groups' => [...$reused['reopened'], ...$reopened],
            'hidden_item_ids' => $reused['hidden'],
        ];
    }

    /**
     * D-270：「いつもの」で選んだ、このリストの持ち物を今日のリストへ戻す。新しい持ち物は作らず、チェックを外すだけなので、
     * 名前・メモ・グループ・並び順・付けた日時と人・チェックの履歴は残り、revision・親の更新日時も変えない（D-25）。
     * D-272（利用者が案から選んだ。D-271 を変更）：外した日時は覚えない。戻した後のチェックは、時間に関係なく新しい購入として
     * 記録する（1分以内の付け直しにしない、D-245）。画面の「元に戻す」だけは、API-11 の undo_reuse で記録を変えずにチェック済みへ戻す。
     * 戻した人を、最後に追加した人にする（D-223。取り消せるのは戻した本人だけ、canUndoReuse）。
     * すでに外れている項目（ほかのメンバーが先に戻したなど）は何も変えない。
     * D-280（利用者の指示）：画面が見ていた前回のチェック（$seenCheckedAts）より後に買われていた項目も、何も変えない
     * （ほかのメンバーが買った直後に、まだ知らない画面から戻して、買った物が未購入に戻るのを防ぐ）。
     * ほかの項目はそのまま戻す（1件のために全体を断らない）。見ていた日時を送らない旧画面は、今までどおり比べない。
     * 比べるのは API が返した日時どうしなので、幅を持たせずにそのまま比べる（幅があると、その間の購入を戻してしまう）。
     * 画面は、自分のチェックの保存が終わってから、保存できた日時を送る（端末の時刻は送らない）。
     * D-285（利用者の指示）：項目だけを隠したものも戻せる。画面が隠した項目と見ていたもの（$unhideItemIds）は再表示し、
     * チェック済みならチェックも外す（未チェックなら再表示だけ）。新しいチェックの記録は作らない。
     * 隠れているのに再表示を頼まれていない項目は、何も変えない（ほかのメンバーが隠したのを、古い画面から再表示しない。
     * 見えないままチェックだけ外すこともしない）。その項目は hidden で返す。
     * 戻した項目と、戻す前の状態（reused）も返す。画面の「元に戻す」は、画面が見ていた古い状態ではなく、この状態へ戻す。
     * D-293（利用者の指示）：隠したグループの中の項目も戻せる。グループを再表示し、選んだ項目だけを出して、残りは個別に隠す
     * （reopenGroups）。すでに再表示されているグループでは、ほかの項目を変えない（ほかのメンバーが再表示した項目を隠さない）。
     *
     * @param  list<int>  $itemIds
     * @param  list<string|null>  $seenCheckedAts  $itemIds と同じ順。送らなければ []
     * @param  list<int>  $unhideItemIds
     * @param  bool  $usesShownItems  D-307：false なら、$unhideItemIds にない見えている項目を変えない（写真から足す API-101 で、
     *                                「くり返し使うリスト」がオフのとき）。チェック済みのまま返すだけで、エラーにはしない
     * @return array{items: Collection<int, PackingListItem>, reused: list<array{id: int, was_checked: bool, was_hidden: bool}>, reopened: list<array{id: int, was_checked: bool, item_ids: list<int>}>, hidden: list<int>}
     */
    private function uncheckForReuse(PackingList $locked, User $user, array $itemIds, array $seenCheckedAts, array $unhideItemIds, bool $usesShownItems = true): array
    {
        if ($itemIds === []) {
            return ['items' => new Collection, 'reused' => [], 'reopened' => [], 'hidden' => []];
        }

        // このリストの削除していない持ち物だけ
        $current = $locked->items()->whereKey($itemIds)->get(['id', 'group_id', 'is_checked', 'is_hidden', 'last_checked_at'])->keyBy('id');
        if ($current->count() !== count($itemIds)) {
            throw ValidationException::withMessages([
                'item_ids' => [__('validation.custom.saved_item_ids.list')],
            ]);
        }
        // D-293：隠したグループの中の項目は、項目そのものを隠していなくても、隠れているものとして扱う
        $hiddenGroups = $locked->groups()->whereKey($current->pluck('group_id')->filter()->unique())
            ->where('is_hidden', true)->get()->keyBy('id');

        $boughtSince = [];
        foreach ($seenCheckedAts as $index => $seen) {
            $last = $current[$itemIds[$index]]->last_checked_at;
            if ($seen !== null && $last?->gt(Carbon::parse($seen))) {
                $boughtSince[] = $itemIds[$index];
            }
        }

        $reused = [];
        $keptHidden = [];
        foreach ($itemIds as $id) {
            $item = $current[$id];
            $isHidden = $item->is_hidden || $hiddenGroups->has($item->group_id);
            // すでに今日のリストにある（ほかのメンバーが先に戻したなど）
            if (! $item->is_checked && ! $isHidden) {
                continue;
            }
            if (! $usesShownItems && ! $isHidden && ! in_array($id, $unhideItemIds, true)) {
                continue;
            }
            $wasBought = in_array($id, $boughtSince, true);
            if ($wasBought || ($isHidden && ! in_array($id, $unhideItemIds, true))) {
                // 戻さなかった理由。買われてチェック済みのままなら、画面は is_checked を見て「購入済み」と知らせる
                if (! ($wasBought && $item->is_checked)) {
                    $keptHidden[] = $id;
                }

                continue;
            }
            $reused[] = ['id' => $id, 'was_checked' => $item->is_checked, 'was_hidden' => $isHidden];
        }

        $reopened = [];
        if ($reused !== []) {
            $reusedIds = array_column($reused, 'id');
            $reopened = $this->reopenGroups(
                $locked, $hiddenGroups->only($current->only($reusedIds)->pluck('group_id')->filter()->unique()->all()), $reusedIds,
            );

            $locked->items()->whereKey($reusedIds)
                ->update(['is_checked' => false, 'is_hidden' => false, 'unchecked_at' => null, 'edited_by' => $user->id]);

            // D-106・D-250：隠した項目を戻すと、空に見えていたグループに項目が入るので、空のときのチェックの記録を外す（API-11 と同じ）
            $filledGroupIds = collect($reused)->where('was_hidden', true)
                ->map(fn (array $entry) => $current[$entry['id']]->group_id)->filter()->unique();
            if ($filledGroupIds->isNotEmpty()) {
                $locked->groups()->whereKey($filledGroupIds)->update(['is_checked' => false]);
            }
        }

        return [
            'items' => $locked->items()->whereKey($itemIds)->orderBy('sort_order')->orderBy('id')->get(),
            'reused' => $reused,
            'reopened' => $reopened,
            'hidden' => $keptHidden,
        ];
    }

    /**
     * D-293（利用者の指示）：隠したグループを再表示し、戻す項目（$reusedIds）のほかは個別に隠す。必要な項目だけを少しずつ出せるようにする。
     * 所属・順番・チェック・履歴・メモは変えない。もともと個別に隠していた項目はそのまま（item_ids に入れず、取り消しで見分ける）。
     * 削除したばかりの項目（一時削除）も隠しておく（「元に戻す」で、選んでいない項目が表示されないように）。
     *
     * @param  Collection<int, PackingListGroup>  $groups  戻す項目が入っている、隠したグループ（D-307：写真の新しい項目を足す先のことも）
     * @param  list<int>  $reusedIds  隠さずに出しておく項目。新しい項目を足すだけなら []
     * @return list<array{id: int, was_checked: bool, item_ids: list<int>}> グループごとの再表示する前の状態。item_ids は、個別には隠していなかった項目
     */
    private function reopenGroups(PackingList $locked, Collection $groups, array $reusedIds): array
    {
        $reopened = [];
        foreach ($groups as $group) {
            $reopened[] = [
                'id' => $group->id,
                'was_checked' => $group->is_checked,
                'item_ids' => $locked->items()->where('group_id', $group->id)->where('is_hidden', false)->orderBy('id')->pluck('id')->all(),
            ];
            $locked->items()->withTrashed()->where('group_id', $group->id)->whereKeyNot($reusedIds)->update(['is_hidden' => true]);
            $group->forceFill(['is_hidden' => false, 'is_checked' => false])->save();
        }

        return $reopened;
    }

    /**
     * API-74 貼り付けた文から、グループと項目をまとめて追加する（F-40、D-161、V-34）。
     * 同じ名前（完全一致）のグループがあればその最後へ入れ、なければ名前付きグループの最後に送った順で作る（チェックの動きは通常）。
     * $items はグループに入れずに末尾へ。メモなしで、全部を確かめてから1回で入れる（部分追加しない）。
     * D-163：is_checked が true の項目はチェック済みで入れ、手でチェックしたときと同じく、付けた日時と付けた人を記録する。
     *
     * @param  list<array{name: string, is_checked: bool}>  $items
     * @param  list<array{name: string, items: list<array{name: string, is_checked: bool}>}>  $groups
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>}
     */
    public function addPasted(User $user, PackingList $list, array $items, array $groups): array
    {
        $groups = array_map(fn (array $group) => [...$group, 'check_mode' => GroupCheckMode::Normal], $groups);

        // D-97：足す項目の件数を、足した本人の1時間の件数に数える。超えるときは1件も足さない
        return $this->additionLimiter->attempt($user->id, $this->countItems($items, $groups), fn () => DB::transaction(function () use ($user, $list, $items, $groups) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            return $this->insertWithGroups($user, $locked, $items, $groups);
        }));
    }

    /**
     * D-97：グループに入れない項目と、グループの中の項目を合わせた件数。
     *
     * @param  list<array{name: string}>  $items
     * @param  list<array{items: list<array{name: string}>}>  $groups
     */
    public function countItems(array $items, array $groups): int
    {
        return count($items) + array_sum(array_map(fn (array $group) => count($group['items']), $groups));
    }

    /**
     * API-34・74・100・101 で共通の、グループと項目をまとめて入れる処理（D-161・D-172・D-308）。親リストをロックした後に呼ぶ
     * （API-100 では、同じトランザクションで作ったばかりのリスト）。
     * 同じ名前（完全一致）のグループがあればその最後へ入れ、なければ名前付きグループの最後に送った順で作る。
     * 送る中に同じ名前が2つあれば1つのグループにまとめる（別のカテゴリーのよく使うグループなど。設定は先のもの）。
     * メモ（memo）を渡すのは写真から足すとき（API-100・101）だけ。渡さなければメモなしで入れる（D-161・D-172）。
     *
     * @param  list<array{name: string, is_checked: bool, memo?: string|null}>  $items
     * @param  list<array{name: string, check_mode: GroupCheckMode, items: list<array{name: string, is_checked: bool, memo?: string|null}>}>  $groups
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>}
     */
    public function insertWithGroups(User $user, PackingList $locked, array $items, array $groups): array
    {
        // V-14：同名は照合順序に頼らず、PHP で完全一致を比べる（API-30・44・45 と同じ）
        $existing = $locked->groups()->get(['id', 'name']);
        $findExisting = fn (string $name) => $existing->first(fn (PackingListGroup $group) => $group->name === $name);
        $newNames = array_values(array_unique(array_filter(
            array_map(fn (array $group) => $group['name'], $groups),
            fn (string $name) => $findExisting($name) === null,
        )));
        if ($existing->count() + count($newNames) > PackingListGroup::MAX_PER_LIST) {
            throw ValidationException::withMessages([
                '_form' => [__('validation.paste_items.group_limit')],
            ]);
        }
        $this->ensureRoom($locked, $this->countItems($items, $groups));

        // 新しいグループは名前付きグループの最後に、送った順で置く。sort_order は0から（API-30・36・45 と同じ）
        $nextGroupOrder = (int) ($locked->groups()->max('sort_order') ?? -1) + 1;
        $createdGroups = new Collection;
        $groupIds = [];
        foreach ($groups as $group) {
            $target = $findExisting($group['name'])
                ?? $createdGroups->first(fn (PackingListGroup $created) => $created->name === $group['name']);
            if ($target === null) {
                $target = $locked->groups()->create([
                    'name' => $group['name'],
                    'sort_order' => $nextGroupOrder++,
                    'check_mode' => $group['check_mode'],
                ]);
                $createdGroups->push($target);
            }
            $groupIds[] = $target->id;
        }

        // 全体の順番の最後から、items → groups の順に送った順で振る。グループの中の並びは全体の順番で決まるので、
        // 今あるグループに入れた項目もそのグループの最後に並ぶ
        $now = now();
        $nextSortOrder = (int) $locked->items()->max('sort_order') + 1;
        $rows = [];
        $add = function (array $item, ?int $groupId) use (&$rows, &$nextSortOrder, $locked, $now, $user) {
            $checked = $item['is_checked'];
            $rows[] = [
                'packing_list_id' => $locked->id,
                'group_id' => $groupId,
                'name' => $item['name'],
                'memo' => $item['memo'] ?? null,
                'sort_order' => $nextSortOrder++,
                'is_checked' => $checked,
                // D-122・D-130：チェック済みで入れる項目は、今チェックしたものとして日時と人を記録する（前回の値はない）
                'last_checked_at' => $checked ? $now : null,
                'checked_by' => $checked ? $user->id : null,
                // D-223：足した本人を、最後に追加・変えた人にする
                'edited_by' => $user->id,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        };
        foreach ($items as $item) {
            $add($item, null);
        }
        foreach ($groups as $index => $group) {
            foreach ($group['items'] as $item) {
                $add($item, $groupIds[$index]);
            }
        }
        $firstSortOrder = $nextSortOrder - count($rows);
        if ($rows !== []) {
            PackingListItem::insert($rows);
        }

        // D-106：空だったグループに項目が入ったら、空のときのチェックの記録を外す
        $filledGroupIds = [];
        foreach ($groups as $index => $group) {
            if ($group['items'] !== []) {
                $filledGroupIds[] = $groupIds[$index];
            }
        }
        if ($filledGroupIds !== []) {
            $locked->groups()->whereKey($filledGroupIds)->update(['is_checked' => false]);
        }

        // D-24・D-59：構造の変更なので revision を増やし、一覧の上に戻す（increment は updated_at も更新する）
        $locked->increment('grouping_revision');

        // is_checked・last_checked_at などのDBの既定値も返すため、足した順（sort_order）で読み直す
        $added = $locked->items()->where('sort_order', '>=', $firstSortOrder)->orderBy('sort_order')->get();
        // D-283：チェック済みで足した項目（API-74、D-163）も、履歴に行を残す（1件ずつ番号で消せるようにする）
        $this->checkHistory->record($added, $user->id);

        return [
            'grouping_revision' => $locked->grouping_revision,
            'groups' => $createdGroups->map(fn (PackingListGroup $group) => $group->refresh()),
            'items' => $added,
        ];
    }

    /**
     * D-97：追加した後の削除していない持ち物が安全上限を超えるなら、何も保存せずに断る。
     * 親リストをロックした後で数えるので、同時に送られても上限を超えない（C-05）。
     */
    private function ensureRoom(PackingList $locked, int $adding): void
    {
        if ($locked->items()->count() + $adding > PackingListItem::MAX_PER_LIST) {
            throw new ApiException(ApiErrorCode::ItemLimitReached, '1つのリストに入れられる項目は2,000件までです。');
        }
    }
}
