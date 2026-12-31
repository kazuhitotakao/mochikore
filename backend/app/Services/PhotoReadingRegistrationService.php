<?php

namespace App\Services;

use App\Enums\GroupCheckMode;
use App\Models\AiRequest;
use App\Models\PackingList;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * 写真の読み取り（F-53）の結果を登録する。1回の読み取り（ai_requests の1行）で登録できるのは1回だけ（D-308）。
 * 読み取りの回数・費用の上限は、写真を読み取るときだけ見る。上限に達した後でも、読み取り済みの結果は登録できる（D-309）。
 */
class PhotoReadingRegistrationService
{
    public function __construct(
        private PackingListService $lists,
        private PackingListItemService $items,
        private ItemAdditionLimiter $additionLimiter,
    ) {}

    /**
     * API-100 読み取って選んだ項目から、リスト・グループ・項目・メモを1回で作る（V-51）。途中で失敗したら何も残さない。
     * 同じ読み取りがもう一度届いたら（連打・応答が届かずに送り直したとき）、何も作らずに最初のリストを返す。
     *
     * @param  array{title: string, category_id: int, description?: string|null, is_recurring?: bool}  $attributes
     * @param  list<array{name: string, memo?: string|null}>  $items
     * @param  list<array{name: string, items: list<array{name: string, memo?: string|null}>}>  $groups
     */
    public function createList(User $user, int $readingId, array $attributes, array $items, array $groups): PackingList
    {
        // D-43：ほかの人の読み取りの番号は、存在しない番号と同じ404にする。
        // 送り直しは、件数の上限（リスト100件・1時間の追加）に達していても最初のリストを返せるよう、数える前に確かめる
        $registered = $this->registeredList($user, $user->aiRequests()->find($readingId) ?? abort(404));
        if ($registered !== null) {
            return $registered;
        }

        // D-97：足す項目の件数を、作った本人の1時間の件数に数える。超えるときは何も作らない
        $count = $this->items->countItems($items, $groups);
        $list = $this->additionLimiter->attempt($user->id, $count, fn () => DB::transaction(function () use ($user, $readingId, $attributes, $items, $groups) {
            // 退会（本人→読み取りの記録）とロックの順番をそろえ、互いに待ち合わないようにする
            User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $reading = $user->aiRequests()->whereKey($readingId)->lockForUpdate()->first() ?? abort(404);
            // C-05：同時に2回届いたときの2回目は、ロックを待った後のここで登録済みになっている
            $registered = $this->registeredList($user, $reading);
            if ($registered !== null) {
                return $registered;
            }

            $list = $this->lists->create($user, $attributes);
            $this->items->insertWithGroups($user, $list, $this->newItems($items), array_map(fn (array $group) => [
                'name' => $group['name'],
                // D-248：リストのグループは normal だけで保存する（グループの種類は旧画面との互換用）
                'check_mode' => GroupCheckMode::Normal,
                'items' => $this->newItems($group['items']),
            ], $groups));

            $reading->packingList()->associate($list);
            $reading->registered_at = now();
            $reading->save();

            // 項目を入れて進んだ版と更新日時を読み直す
            return $list->refresh();
        }));

        // D-97：最初のリストを返しただけなら何も足していないので、数えた分を戻す
        if (! $list->wasRecentlyCreated) {
            $this->additionLimiter->refund($user->id, $count);
        }

        return $list;
    }

    /**
     * 登録済みの読み取りなら最初に登録したリスト、まだなら null。
     * 登録したリストを削除していたら、存在しないリストと同じ404にする（消したリストを、送り直しで作り直さない）。
     */
    private function registeredList(User $user, AiRequest $reading): ?PackingList
    {
        if ($reading->registered_at === null) {
            return null;
        }

        return $user->packingLists()->find($reading->packing_list_id) ?? abort(404);
    }

    /**
     * V-51：写真のチェックの印は使わず、どの項目もチェックなしで足す。
     *
     * @param  list<array{name: string, memo?: string|null}>  $items
     * @return list<array{name: string, memo: string|null, is_checked: bool}>
     */
    private function newItems(array $items): array
    {
        return array_map(fn (array $item) => [
            'name' => $item['name'],
            'memo' => $item['memo'] ?? null,
            'is_checked' => false,
        ], $items);
    }
}
