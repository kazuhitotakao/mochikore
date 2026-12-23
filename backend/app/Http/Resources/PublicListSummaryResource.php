<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-15 公開リスト一覧の1件。D-136：公開用の写し（PublicList）を返す。
 * 本人の公開リスト（API-14・73・81・83）も同じ形で返す。
 */
class PublicListSummaryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        // D-32：本人が選んだときだけ今の表示名を出す。退会して所有者がいなくなった場合は null になる。
        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'author_display_name' => $this->show_display_name ? $this->user?->display_name : null,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            // D-23・D-136：最初に公開した日時。公開内容を更新しても変わらない
            'published_at' => $this->published_at,
            // D-203：いいねとコピーした人の数（withReactionCounts で読む）。誰がしたかは返さない
            'likes_count' => $this->likes_count,
            'copies_count' => $this->copies_count,
            // D-82：付けたタグの名前を、選んだ順に（最初に登録された書き方）
            'tags' => $this->tags->pluck('name'),
        ];
    }
}
