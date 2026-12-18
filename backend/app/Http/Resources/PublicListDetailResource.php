<?php

namespace App\Http\Resources;

use App\Models\PublicListGroup;
use App\Models\PublicListItem;
use Illuminate\Http\Request;

/**
 * API-16 公開リストの内容。D-136：公開用の写しの groups・items を表示順で読み込んでから使う。
 */
class PublicListDetailResource extends PublicListSummaryResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            // D-203：見ている人がいいねしているか（withExists の is_liked）・公開した本人か（いいねのボタンを出さない）。
            // 公開画面はログインなしでも開けるので、ログインしていない・期限切れのときはどちらも false
            'is_liked' => (bool) $this->is_liked,
            'is_owner' => $this->user_id !== null && $this->user_id === $request->user('sanctum')?->id,
            'groups' => $this->groups->map(fn (PublicListGroup $group) => [
                'id' => $group->id,
                'name' => $group->name,
                'sort_order' => $group->sort_order,
                // D-122：「繰り返し利用」の印を出すための設定だけを返す
                'check_mode' => $group->check_mode,
            ]),
            // 写しにはチェック状態・前回チェックした日・チェックした人を持たない（D-136）
            'items' => $this->items->map(fn (PublicListItem $item) => [
                'id' => $item->id,
                'name' => $item->name,
                // D-141：公開した時点のメモ。元のメモを変えても変わらない（D-136）
                'memo' => $item->memo,
                'group_id' => $item->group_id,
                'sort_order' => $item->sort_order,
                'is_repeating' => $item->is_repeating,
            ]),
        ];
    }
}
