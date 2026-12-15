<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * API-05 自分のリスト一覧の1行（D-63）。category と items_count・unchecked_items_count（D-187）・members_count と、
 * 自分で並べた順の位置（inIndexOrder の sort_order、D-170）・ピン留め（is_pinned、D-218）を読み込んでから使う。
 */
class PackingListSummaryResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $isOwner = $this->user_id === $request->user()->id;

        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            // 削除済み（SoftDeletes）の持ち物は数えない
            'items_count' => $this->items_count,
            // D-187：カードの右に出す未チェックの数（削除済みは数えない）
            'unchecked_items_count' => $this->unchecked_items_count,
            'is_public' => $isOwner && $this->is_public,
            'public_list_id' => $isOwner ? $this->publicList?->id : null,
            // 一覧の限定公開の印には状態だけが要るため、リンクそのものは返さない（D-114）。
            'has_share_link' => $isOwner && $this->share_token !== null && $this->moderated_at === null,
            // D-119：参加しているリストも一覧に出すので、所有者かと、メンバーの数（所有者を除く）を返す
            'is_owner' => $isOwner,
            'member_count' => $this->members_count,
            // D-138：「招待中」の印のため、所有者のリストに有効な招待リンクがあるかだけを返す（招待リンクの文字は返さない、D-119）
            'is_inviting' => $isOwner && $this->hasValidInvite(),
            'updated_at' => $this->updated_at,
            // D-170：作成日の並び順と、カードに出す作成日のため
            'created_at' => $this->created_at,
            // D-170：「自分で並べた順」での本人の位置（上から0〜）。まだ並べていなければ null。
            // 並び順を切り替えた瞬間に、画面だけで並べ直せるように返す
            'sort_order' => $this->sort_order,
            // D-218：本人がピン留めしているか（人ごと。ほかのメンバーのピン留めは返さない）。一覧の先頭にまとめ、印を出す
            'is_pinned' => (bool) $this->is_pinned,
            // D-238：本人が一覧から非表示にしているか（人ごと）。画面は一覧の下の「非表示のリスト」に分ける
            'is_hidden' => (bool) $this->is_hidden,
        ];
    }
}
