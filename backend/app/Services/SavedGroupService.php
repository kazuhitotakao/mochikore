<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Enums\GroupCheckMode;
use App\Exceptions\ApiException;
use App\Models\SavedGroup;
use App\Models\SavedGroupItem;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

class SavedGroupService
{
    /**
     * API-40 よく使うグループの保存（F-28）。同じカテゴリーに同じ名前があれば、増やさずにそれを返す（V-21）。
     * D-248：check_mode は旧画面との互換用で、いつも normal で覚える。repeat が来たら、中の項目をすべて繰り返し利用にする。
     * D-172：$itemNames（中の項目の名前、保存した順）を送ったときは、中の項目も丸ごと置き換える。
     * null（グループ整理の保存）なら、新しい候補は中の項目なし、同じ名前の候補は中の項目を変えない。
     * 新しく作ったものは wasRecentlyCreated が true になり、応答は201、既存なら200になる。
     *
     * @param  list<string>|null  $itemNames
     * @param  list<int>  $repeatingItemIndexes
     */
    public function save(User $user, string $name, int $categoryId, GroupCheckMode $checkMode, ?array $itemNames = null, array $repeatingItemIndexes = []): SavedGroup
    {
        return DB::transaction(function () use ($user, $name, $categoryId, $checkMode, $itemNames, $repeatingItemIndexes) {
            // D-248：旧画面が送る repeat は、中の項目をすべて繰り返し利用にして、候補は normal で覚える
            $allRepeating = $checkMode === GroupCheckMode::Repeat;
            $checkMode = GroupCheckMode::Normal;
            // C-05：99件の人が同時に2件送っても101件にならないよう、本人の行をロックしてから数える。
            // 同じ候補の中の項目を同時に置き換えても、混ざらずにどちらか一方になる
            User::whereKey($user->id)->lockForUpdate()->first();

            // name は utf8mb4_bin なので、「はは」と「ぱぱ」、大文字と小文字は別の名前になる（D-102）
            $savedGroup = $user->savedGroups()->where('category_id', $categoryId)->where('name', $name)->first();
            if ($savedGroup) {
                // 同じ設定なら update は何も保存しない
                $savedGroup->update(['check_mode' => $checkMode]);
            } else {
                // D-102：上限で断るのは新しい候補だけ。同名の既存候補は100件でも返す
                if ($user->savedGroups()->count() >= SavedGroup::MAX_PER_USER) {
                    throw new ApiException(ApiErrorCode::SavedGroupLimitReached, '保存できるのは100件までです。');
                }

                try {
                    $savedGroup = $user->savedGroups()->create([
                        'name' => $name,
                        'category_id' => $categoryId,
                        'check_mode' => $checkMode,
                    ]);
                } catch (UniqueConstraintViolationException) {
                    // C-05：ロックしていても一意制約に当たったときは、500にせず既存の候補を返す
                    $savedGroup = $user->savedGroups()->where('category_id', $categoryId)->where('name', $name)->firstOrFail();
                    $savedGroup->update(['check_mode' => $checkMode]);
                }
            }

            if ($itemNames !== null) {
                // D-172：同じ名前を保存し直したら、確認せずに新しい内容で上書きする（D-122 の上書きを中の項目にも広げた）
                $savedGroup->items()->delete();
                // 200件まで送れるので、1件ずつではなくまとめて入れる
                SavedGroupItem::insert(array_map(
                    fn (string $itemName, int $index) => [
                        'saved_group_id' => $savedGroup->id,
                        'name' => $itemName,
                        'sort_order' => $index,
                        'is_repeating' => $allRepeating || in_array($index, $repeatingItemIndexes, true),
                    ],
                    $itemNames,
                    array_keys($itemNames),
                ));
            } elseif ($allRepeating) {
                // 中の項目を送らない保存（グループ整理から）では、今覚えている項目を繰り返し利用にする
                $savedGroup->items()->where('is_repeating', false)->update(['is_repeating' => true]);
            }

            return $savedGroup;
        });
    }
}
