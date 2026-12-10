<?php

namespace App\Services;

use App\Models\PublicList;
use App\Models\PublicListCopy;
use App\Models\PublicListLike;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * D-203：公開リストへのいいねと、コピーした人の記録。どちらも1つの公開内容に1人1行で、数だけを返す。
 */
class PublicReactionService
{
    /**
     * API-84 いいねする。すでにいいねしていても成功にする（送り直しで数を増やさない）。
     *
     * @return array{is_liked: bool, likes_count: int}
     */
    public function like(User $user, PublicList $publicList): array
    {
        return DB::transaction(function () use ($user, $publicList) {
            // 公開内容の削除・運営の取り下げと直列にし、消えた公開内容には記録しない
            $locked = PublicList::listed()->whereKey($publicList->id)->sharedLock()->first() ?? abort(404);
            if ($locked->user_id === $user->id) {
                throw ValidationException::withMessages(['_form' => [__('validation.public_like.own')]]);
            }
            PublicListLike::insertOrIgnore([
                'public_list_id' => $locked->id,
                'user_id' => $user->id,
                'created_at' => now(),
            ]);

            return $this->likeState($user, $locked);
        }, 3);
    }

    /**
     * API-85 いいねを取り消す。いいねしていなくても成功にする。
     *
     * @return array{is_liked: bool, likes_count: int}
     */
    public function unlike(User $user, PublicList $publicList): array
    {
        return DB::transaction(function () use ($user, $publicList) {
            $locked = PublicList::listed()->whereKey($publicList->id)->sharedLock()->first() ?? abort(404);
            $locked->likes()->where('user_id', $user->id)->delete();

            return $this->likeState($user, $locked);
        }, 3);
    }

    /**
     * API-17 のコピーを記録する。コピーした人の数は、後でコピーを消しても減らさない。
     * 本人のコピーは数えない（D-117）。呼ぶ側で公開内容をロックしておく。
     */
    public function recordCopyLocked(User $user, PublicList $locked): void
    {
        if ($locked->user_id === $user->id) {
            return;
        }
        PublicListCopy::insertOrIgnore([
            'public_list_id' => $locked->id,
            'user_id' => $user->id,
            'created_at' => now(),
        ]);
    }

    /**
     * @return array{is_liked: bool, likes_count: int}
     */
    private function likeState(User $user, PublicList $locked): array
    {
        return [
            'is_liked' => $locked->likes()->where('user_id', $user->id)->exists(),
            'likes_count' => $locked->likes()->count(),
        ];
    }
}
