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
        private PrivateGroupService $privateGroups,
        private CheckHistoryService $checkHistory,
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

            $anchor = $position === null ? null : $this->makeRoomAfter($locked, $user, $position);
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

            $this->privateGroups->recordChange($locked, $user, $anchor === null || ! $anchor->isPrivate());

            // DB の既定値を読み直し、通知判定に使うグループの公開範囲はロック中の値を保つ。
            return $item->refresh()->setRelation('group', $anchor?->group);
        }));
    }

    /** @param array{group_id: int, item_id: int} $position */
    private function makeRoomAfter(PackingList $locked, User $user, array $position): PackingListItem
    {
        $groupItems = $locked->items()->where('group_id', $position['group_id']);
        $anchor = (clone $groupItems)->visibleTo($user)->with('group')->find($position['item_id']);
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
     *
     * @param  array{name?: string, memo?: string|null, is_checked?: bool, is_hidden?: bool, undo_reuse?: bool}  $attributes
     */
    public function update(User $user, PackingListItem $item, array $attributes): PackingListItem
    {
        return DB::transaction(function () use ($user, $item, $attributes) {
            // API-38 が削除対象を確かめている間は、チェックを変えない。
            $list = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();
            abort_unless($list->isAccessibleBy($user), 404);
            $item = $list->items()->visibleTo($user)->with('group')->findOrFail($item->id);
            $item->setRelation('packingList', $list);

            $lastCheckedAt = $item->last_checked_at;
            $undoReuse = ($attributes['undo_reuse'] ?? false) === true;
            unset($attributes['undo_reuse']);
            if ($undoReuse) {
                // D-272：取り消せないときは、チェックを付けない（新しい購入として記録しない）。
                // 取り消せるときは、日時・付けた人・履歴を変えずにチェックだけ戻す
                if (! $this->canUndoReuse($user, $item)) {
                    unset($attributes['is_checked']);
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

            // D-24・D-25：名前・メモ（D-141）を変えたリストは一覧の上に戻す。チェックだけでは親の日時を変えない。
            // D-236：「自分だけ」のグループの項目は、ほかのメンバーの一覧の順番を動かさないよう、親の日時を変えない
            if ($renamed && ! $item->isPrivate()) {
                $list->touch();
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
     */
    private function recordCheck(User $user, PackingListItem $item, bool $checked): void
    {
        // 同じ状態の送り直しでは、日時を進めない
        if ($checked === $item->is_checked) {
            return;
        }

        $since = now()->subSeconds(PackingListItem::CHECK_CORRECTION_SECONDS);
        if ($checked) {
            if (! $item->unchecked_at?->gte($since)) {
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
     */
    private function canUndoReuse(User $user, PackingListItem $item): bool
    {
        return ! $item->is_checked
            && $item->last_checked_at !== null
            && $item->unchecked_at === null
            && $item->edited_by === $user->id;
    }

    /**
     * API-97 チェックの履歴を1件消す（D-283、利用者の指示）。チェックだけの変更なので、版も親の更新日時も変えない（D-25）。
     * 消す履歴は行の番号で決める（日時・順番では決めない）。見つからなければ404（ほかの端末で先に消したときも）。
     * いちばん新しい履歴で、項目が今チェック済みなら「チェックの取り消し」として、チェックも外す。
     * 画面がチェックを外すと確かめた（$uncheck）ときだけ外し、そうでなければ何も変えずに断る
     * （古い画面の「履歴を削除」で、チェックを外さない）。ほかの人が後からチェックしていれば、いちばん新しい履歴ではないので、
     * その人のチェックは外れない。
     */
    public function deleteCheck(User $user, PackingListItem $item, int $checkId, bool $uncheck): PackingListItem
    {
        return DB::transaction(function () use ($user, $item, $checkId, $uncheck) {
            // チェック（API-11・37）と同じ親リストのロックで、同じ項目のチェック・ほかの履歴の削除と混ざらないようにする
            $list = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();
            abort_unless($list->isAccessibleBy($user), 404);
            $item = $list->items()->visibleTo($user)->with('group')->findOrFail($item->id);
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
            if ($latest && $item->is_checked && ! $uncheck) {
                throw ValidationException::withMessages(['uncheck' => [__('validation.check_history.checked')]]);
            }

            $check->delete();
            $this->checkHistory->syncItem($item);
            if ($latest) {
                $item->is_checked = false;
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
    public function delete(User $user, PackingListItem $item): bool
    {
        return DB::transaction(function () use ($user, $item) {
            $locked = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();

            // 同じ持ち物の削除が同時に届いても、2回目は削除済みとして404にし、revision を二重に増やさない。
            // D-236：ロックを待つ間にほかのメンバーの「自分だけ」のグループへ入った項目も、存在しない項目と同じ404にする
            $target = $locked->items()->visibleTo($user)->whereKey($item->id)->first()
                ?? throw (new ModelNotFoundException)->setModel(PackingListItem::class);
            $target->delete();

            // updated_at も新しくなり、削除したリストは一覧の上に戻る（D-24）。
            // D-136：公開内容は写しなので、0件になっても自動で非公開にしない（D-51をやめた）。
            // D-236：「自分だけ」のグループの項目なら、本人の版だけを進める
            $this->privateGroups->recordChange($locked, $user, ! $target->isPrivate());

            return $locked->is_public;
        });
    }

    /**
     * API-38 選んだ持ち物とグループをまとめて削除する（F-26、D-100）。確認してから消すので、画面は戻す候補にしない。
     * 持ち物は1件ずつの削除と同じく一時削除（deleted_at）にし、定期処理で完全に消す（D-35）。
     * 選んだグループに画面で見えていなかった持ち物（別の端末で足したもの）は消さず、DB の SET NULL で未分類へ移る。
     * D-236：「自分だけ」のグループは、見えていなかった持ち物も未分類（みんなで共有）へ移さず、一緒に完全に消す。
     *
     * @param  list<int>  $itemIds
     * @param  list<int>  $groupIds
     * @return bool 親リストの is_public（D-136：削除しても公開内容は変わらない）
     */
    public function bulkDelete(User $user, PackingList $list, array $itemIds, array $groupIds, bool $checkedOnly = false): bool
    {
        return DB::transaction(function () use ($user, $list, $itemIds, $groupIds, $checkedOnly) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // V-20：ロックした後で、同じリストの削除していない持ち物と、同じリストのグループか確かめる。
            // 1件でも違えば、何も消さずに全体を拒否する。
            // D-236：ほかのメンバーの「自分だけ」のグループと中の項目は、存在しないものと同じに断る
            $groups = $locked->groups()->visibleTo($user)->whereKey($groupIds)->get();
            $items = $locked->items()->visibleTo($user)->whereKey($itemIds);
            // D-265：画面の「チェック済みを削除」はなくした。開いたままの旧画面が送る checked_only だけを受け、
            // 確認画面を出した後でチェックが変わっても、未チェックの項目は削除しない。
            // D-264：繰り返し利用の設定（is_repeating）はもう使わないので、対象から外さない
            if ($checkedOnly) {
                // D-250：非表示の項目・非表示のグループの項目も、見えていないので消さない
                $items->shown()->where('is_checked', true);
            }
            $validItems = $items->count() === count($itemIds);
            if (! $validItems || $groups->count() !== count($groupIds)) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.bulk_delete.items')],
                ]);
            }
            // D-236：みんなに見える項目・グループを1つでも消すときだけ、みんなの版を進める
            $sharedChanged = $locked->items()->shared()->whereKey($itemIds)->exists()
                || $groups->contains(fn (PackingListGroup $group) => ! $group->isPrivate());

            if ($itemIds !== []) {
                // SoftDeletes の範囲で delete すると、deleted_at を入れる一時削除になる
                $locked->items()->whereKey($itemIds)->delete();
            }
            $this->privateGroups->deleteGroups($groups);

            // updated_at も新しくなり、削除したリストは一覧の上に戻る（D-24・D-59）。
            // D-136：公開内容は写しなので、0件になっても自動で非公開にしない（D-51をやめた）
            $this->privateGroups->recordChange($locked, $user, $sharedChanged);

            return $locked->is_public;
        });
    }

    /**
     * API-25 削除した持ち物を戻す。D-35：同じ行を戻すので、id・名前・チェック状態は削除前のまま。
     * グループが消えていれば、DB（ON DELETE SET NULL）がすでに未分類にしている。
     */
    public function restore(User $user, PackingListItem $item): PackingListItem
    {
        $restore = fn () => DB::transaction(function () use ($user, $item) {
            $locked = PackingList::whereKey($item->packing_list_id)->lockForUpdate()->firstOrFail();

            // ロックした後で読み直す。この間に完全に削除されていたら404。
            // D-236：ほかのメンバーの「自分だけ」のグループの項目も、存在しない項目と同じ404にする
            $target = $locked->items()->withTrashed()->visibleTo($user)->whereKey($item->id)->first()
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

            // 構造が変わったので revision を増やす。updated_at も新しくなり一覧の上に戻る（D-24・D-59）。
            // 公開内容（写し）は変えない（D-136）。D-236：「自分だけ」のグループの項目なら、本人の版だけを進める
            $this->privateGroups->recordChange($locked, $user, ! $target->isPrivate());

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
     *
     * @param  list<int>  $itemIds  同じリストの削除していない持ち物すべてのID（新しい順）
     * @param  array{item_id: int, group_id: int|null}|null  $move
     */
    public function reorder(User $user, PackingList $list, array $itemIds, ?array $move = null): void
    {
        DB::transaction(function () use ($user, $list, $itemIds, $move) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            // V-10：ロックした後で、削除していない持ち物すべてを1回ずつ含むか確かめる。
            // 不足・他リスト・存在しない・削除済みのIDがあれば、何も変えずに全体を拒否する。
            // D-236：ほかのメンバーの「自分だけ」のグループの項目は、この人の画面にないので含めない
            $activeIds = $locked->items()->visibleTo($user)->pluck('id')->sort()->values()->all();
            $sentIds = collect($itemIds)->sort()->values()->all();
            if ($sentIds !== $activeIds) {
                throw ValidationException::withMessages([
                    'item_ids' => [__('validation.custom.item_ids.list')],
                ]);
            }

            $sharedBefore = $this->privateGroups->hasPrivateGroups($locked, $user) ? $this->privateGroups->sharedShape($locked) : null;

            // V-17：動かした持ち物は並べ替える持ち物の中にあり、移動先は同じリストのグループ（または未分類）だけ。
            // D-236：本人の「自分だけ」のグループから「みんなで共有」へは動かせる（逆は D-282 で断る）
            if ($move !== null) {
                $validTarget = $move['group_id'] === null
                    || $locked->groups()->visibleTo($user)->whereKey($move['group_id'])->exists();
                if (! in_array($move['item_id'], $itemIds, true) || ! $validTarget) {
                    throw ValidationException::withMessages([
                        'move' => [__('validation.custom.move.list')],
                    ]);
                }
                // D-282：みんなで共有の項目（グループに入っていない項目も）は、「自分だけ」のグループへ移せない。
                // ほかのメンバーの項目を見えなくし、抜ける・外す・退会のときに一緒に消してしまうため。「自分だけ」どうしの移動は今までどおり
                if ($move['group_id'] !== null
                    && $locked->groups()->whereKey($move['group_id'])->whereNotNull('private_user_id')->exists()
                    && $locked->items()->shared()->whereKey($move['item_id'])->exists()) {
                    throw ValidationException::withMessages([
                        'move' => [__('validation.private_group.move_in')],
                    ]);
                }
                // group_id は Fillable に入れていないので、クエリで直接変える
                $locked->items()->whereKey($move['item_id'])->update(['group_id' => $move['group_id']]);
                if ($move['group_id'] !== null) {
                    // D-106：グループに入ったら、中の持ち物からチェックを決める。
                    $locked->groups()->whereKey($move['group_id'])->update(['is_checked' => false]);
                }
            }

            // D-236：見えない項目（ほかのメンバーの「自分だけ」のグループの中）は、今の順のまま後ろに付ける
            $hiddenIds = $locked->items()->whereKeyNot($itemIds)->orderBy('sort_order')->orderBy('id')->pluck('id')->all();
            $this->writeOrder($locked, [...$itemIds, ...$hiddenIds]);

            // D-24・D-59：並べ替えたリストは一覧の上に戻り、revision も増える。
            // D-236：本人の「自分だけ」のグループの中だけを動かしたときは、本人の版だけを進める
            $this->privateGroups->recordChange($locked, $user, $sharedBefore === null || $sharedBefore !== $this->privateGroups->sharedShape($locked));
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
            // V-19：同じリストの削除していない持ち物だけ。1件でも違えば、何も変えずに全体を拒否する。
            // D-236：ほかのメンバーの「自分だけ」のグループの項目は、存在しないものと同じに断る
            if ($list->items()->visibleTo($user)->whereKey($itemIds)->count() !== count($itemIds)) {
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
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>, unchecked_items: Collection<int, PackingListItem>}
     */
    public function addFromSaved(PackingList $list, User $user, array $savedItemIds, array $savedGroupIds, array $itemIds, int $baseRevision, array $seenCheckedAts = []): array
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
        return $this->additionLimiter->attempt($user->id, $this->countItems($items, $groups), fn () => DB::transaction(function () use ($user, $list, $items, $groups, $itemIds, $baseRevision, $seenCheckedAts) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();
            $adding = $items !== [] || $groups !== [];

            // V-13：パネルを開いた後にリストが変わっていたら上書きしない。応答が届かずに同じ値で送り直されたときも、
            // 前回の追加で revision が増えているので、ここで止まって二重に追加しない
            // D-236：比べるのは、この人に返した版（みんなの版＋本人の版）
            // D-270：チェックを外して戻すだけなら構造は変わらないので、ほかのメンバーの追加などで版が進んでいても断らない
            if ($adding && $this->privateGroups->revisionFor($locked, $user) !== $baseRevision) {
                throw new ApiException(ApiErrorCode::GroupingConflict, 'リストが変更されています。読み直してください。');
            }

            $unchecked = $this->uncheckForReuse($locked, $user, $itemIds, $seenCheckedAts);
            $result = $adding
                ? $this->insertWithGroups($user, $locked, $items, $groups)
                : ['grouping_revision' => $this->privateGroups->revisionFor($locked, $user), 'groups' => new Collection, 'items' => new Collection];

            return [...$result, 'unchecked_items' => $unchecked];
        }));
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
     *
     * @param  list<int>  $itemIds
     * @param  list<string|null>  $seenCheckedAts  $itemIds と同じ順。送らなければ []
     * @return Collection<int, PackingListItem>
     */
    private function uncheckForReuse(PackingList $locked, User $user, array $itemIds, array $seenCheckedAts): Collection
    {
        if ($itemIds === []) {
            return new Collection;
        }

        // このリストの削除していない持ち物だけ。ほかのメンバーの「自分だけ」のグループの項目は、存在しないものと同じに断る（D-236）
        $current = $locked->items()->visibleTo($user)->whereKey($itemIds)->get(['id', 'last_checked_at'])->keyBy('id');
        if ($current->count() !== count($itemIds)) {
            throw ValidationException::withMessages([
                'item_ids' => [__('validation.custom.saved_item_ids.list')],
            ]);
        }

        $boughtSince = [];
        foreach ($seenCheckedAts as $index => $seen) {
            $last = $current[$itemIds[$index]]->last_checked_at;
            if ($seen !== null && $last?->gt(Carbon::parse($seen))) {
                $boughtSince[] = $itemIds[$index];
            }
        }

        $locked->items()->whereKey(array_diff($itemIds, $boughtSince))->where('is_checked', true)
            ->update(['is_checked' => false, 'unchecked_at' => null, 'edited_by' => $user->id]);

        return $locked->items()->whereKey($itemIds)->orderBy('sort_order')->orderBy('id')->get();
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
     * @param  list<array{name: string, is_checked: bool}>  $items
     * @param  list<array{items: list<array{name: string, is_checked: bool}>}>  $groups
     */
    private function countItems(array $items, array $groups): int
    {
        return count($items) + array_sum(array_map(fn (array $group) => count($group['items']), $groups));
    }

    /**
     * API-34・74 で共通の、グループと項目をまとめて入れる処理（D-161・D-172）。親リストをロックした後に呼ぶ。
     * 同じ名前（完全一致）のグループがあればその最後へ入れ、なければ名前付きグループの最後に送った順で作る。
     * 送る中に同じ名前が2つあれば1つのグループにまとめる（別のカテゴリーのよく使うグループなど。設定は先のもの）。
     *
     * @param  list<array{name: string, is_checked: bool}>  $items
     * @param  list<array{name: string, check_mode: GroupCheckMode, items: list<array{name: string, is_checked: bool}>}>  $groups
     * @return array{grouping_revision: int, groups: Collection<int, PackingListGroup>, items: Collection<int, PackingListItem>}
     */
    private function insertWithGroups(User $user, PackingList $locked, array $items, array $groups): array
    {
        // V-14：同名は照合順序に頼らず、PHP で完全一致を比べる（API-30・44・45 と同じ）。
        // D-236：この人に見えるグループ（「みんなで共有」と本人の「自分だけ」）だけから探す。
        // 同じ名前が両方にあれば、表示順で先のグループへ入れる。新しく作るグループは「みんなで共有」なので、その数だけ数える
        $existing = $locked->groups()->visibleTo($user)->orderBy('sort_order')->orderBy('id')->get(['id', 'name', 'private_user_id']);
        $findExisting = fn (string $name) => $existing->first(fn (PackingListGroup $group) => $group->name === $name);
        $newNames = array_values(array_unique(array_filter(
            array_map(fn (array $group) => $group['name'], $groups),
            fn (string $name) => $findExisting($name) === null,
        )));
        $sharedCount = $existing->reject(fn (PackingListGroup $group) => $group->isPrivate())->count();
        if ($sharedCount + count($newNames) > PackingListGroup::MAX_PER_LIST) {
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

        // D-24・D-59：構造の変更なので revision を増やし、一覧の上に戻す（increment は updated_at も更新する）。
        // D-236：本人の「自分だけ」のグループにだけ足したときは、本人の版だけを進める
        $sharedChanged = $items !== [] || $createdGroups->isNotEmpty()
            || $existing->whereIn('id', $groupIds)->contains(fn (PackingListGroup $group) => ! $group->isPrivate());
        $this->privateGroups->recordChange($locked, $user, $sharedChanged);

        // is_checked・last_checked_at などのDBの既定値も返すため、足した順（sort_order）で読み直す
        $added = $locked->items()->where('sort_order', '>=', $firstSortOrder)->orderBy('sort_order')->get();
        // D-283：チェック済みで足した項目（API-74、D-163）も、履歴に行を残す（1件ずつ番号で消せるようにする）
        $this->checkHistory->record($added, $user->id);

        return [
            'grouping_revision' => $this->privateGroups->revisionFor($locked, $user),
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
