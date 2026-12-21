<?php

namespace App\Services;

use App\Enums\ApiErrorCode;
use App\Exceptions\ApiException;
use App\Models\PackingList;
use App\Models\PackingListHide;
use App\Models\PackingListMember;
use App\Models\PackingListPin;
use App\Models\PackingListSortOrder;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * 共同編集の招待リンクとメンバー（F-34、D-119）。
 * 招待・参加は、本人 → リストの順にロックし、人数の上限と公開との両立しない条件を同時の操作でも守る。
 */
class CollaborationService
{
    public function __construct(
        private CombinedViewService $combinedViews,
        private PrivateGroupService $privateGroups,
    ) {}

    /**
     * API-56 招待リンクを作る。有効なリンクがあれば同じものを返し、期限も延ばさない。
     * 止めた後・期限切れの後は、別のリンクを新しく作る。
     */
    public function createInviteLink(PackingList $list): PackingList
    {
        return DB::transaction(function () use ($list) {
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->firstOrFail();

            if ($locked->moderated_at !== null) {
                throw new ApiException(ApiErrorCode::ListModerated, 'このリストは運営により非公開になっています。');
            }
            // D-119：共同編集は非公開のリストだけ。公開・リンクで共有と同時に使わせない
            if ($locked->share_token !== null) {
                throw new ApiException(ApiErrorCode::ListNotPrivate, 'リンクで共有中のリストは、共同編集にできません。');
            }

            if (! $locked->hasValidInvite()) {
                $locked->invite_token = Str::random(PackingList::INVITE_TOKEN_LENGTH);
                $locked->invite_expires_at = now()->addDays(PackingList::INVITE_LIFETIME_DAYS);
                // 招待はリストの内容ではないので、自分のリスト一覧の順番（updated_at、D-24）を変えない
                $locked->timestamps = false;
                $locked->save();
            }

            return $locked;
        });
    }

    /**
     * API-57 招待リンクを止める。リンクがなくても成功にする。参加済みのメンバーは残る。
     */
    public function stopInviteLink(PackingList $list): void
    {
        $list->invite_token = null;
        $list->invite_expires_at = null;
        // 作るときと同じく、自分のリスト一覧の順番を変えない
        $list->timestamps = false;
        $list->save();
    }

    /**
     * API-61 招待リンクのリストを探す。止めた・期限切れ・形の違うリンクは null（画面は404）。
     */
    public function findByInvite(string $token): ?PackingList
    {
        $list = PackingList::where('invite_token', $token)->first();

        return $list?->hasValidInvite() ? $list : null;
    }

    /**
     * API-62 招待リンクから参加する。所有者・参加済みの人は、何も変えずに成功にする（送り直しても同じ）。
     */
    public function join(User $user, string $token): PackingList
    {
        return DB::transaction(function () use ($user, $token) {
            // 同じ人が別々のリストへ同時に参加しても、参加できる数（100件）を超えないよう、本人→リストの順にロックする
            $account = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            // 止める操作・ほかの人の参加と同時でも、止めたリンクでの参加や10人を超える参加をさせない
            $list = PackingList::where('invite_token', $token)->lockForUpdate()->first();
            if ($list === null || ! $list->hasValidInvite()) {
                abort(404);
            }

            if ($list->isAccessibleBy($account)) {
                return $list;
            }

            // 所有者を入れて10人まで。メンバーの表には所有者がいないので1を足して数える
            if ($list->members()->count() + 1 >= PackingList::MAX_PEOPLE) {
                throw new ApiException(ApiErrorCode::MemberLimitReached, 'このリストのメンバーは10人までです。');
            }
            if ($account->memberships()->count() >= User::MAX_JOINED_LISTS) {
                throw new ApiException(ApiErrorCode::JoinedListLimitReached, '参加できるリストは100件までです。');
            }

            // D-260：抜けて、まだ元に戻せる間に招待リンクから参加し直したときは、抜けた行を外したときと同じく片付けてから
            // 新しく参加する（前の並び順・ピン留め・非表示・自分だけのグループを持ち越さない）
            $left = PackingListMember::onlyTrashed()
                ->where('packing_list_id', $list->id)
                ->where('user_id', $account->id)
                ->first();
            if ($left !== null) {
                $this->forget($left);
                $left->forceDelete();
            }

            $list->members()->create(['user_id' => $account->id]);

            return $list;
        });
    }

    /**
     * API-59 所有者がメンバーを外す。すぐに後片付けをして完全に消す（外された人には「元に戻す」を出さない、D-260）。
     * 足した持ち物は残り、リストの更新日時も変えない。グループ整理・並べ替えと同じ親リストをロックしてから消す。
     */
    public function remove(PackingListMember $member): void
    {
        DB::transaction(function () use ($member) {
            PackingList::whereKey($member->packing_list_id)->lockForUpdate()->first();
            $this->forget($member);
            $member->forceDelete();
        });
    }

    /**
     * API-60 メンバーが自分で抜ける。D-260（利用者が選んだ）：「元に戻す」（API-93）のために行を一時削除するだけにし、
     * 自分だけのグループ・まとめ表示・並び順・ピン留め・非表示は、次の日の0時の整理（purgeLeft）まで残す。
     * 抜けている間はメンバーとして数えず、リストも見せない。足した持ち物は残り、リストの更新日時も変えない。
     */
    public function leave(PackingListMember $member): void
    {
        DB::transaction(function () use ($member) {
            // 戻す・参加し直す・整理と同じ親リストのロックを取る
            PackingList::whereKey($member->packing_list_id)->lockForUpdate()->first();
            $member->delete();
        });
    }

    /**
     * API-93 抜けたリストに戻る（D-260）。次の日の0時の整理までだけ戻れる。参加（API-62）と同じく本人 → リストの順にロックし、
     * 人数・参加できる数の上限を確かめる。すでに戻っていれば何も変えずに成功にする（送り直しても同じ）。
     * 抜けた後に、所有者がリストを削除した・整理で消えた・参加し直した後に外されたときは404。
     */
    public function restoreMembership(User $user, PackingList $list): void
    {
        DB::transaction(function () use ($user, $list) {
            $account = User::whereKey($user->id)->lockForUpdate()->firstOrFail();
            $locked = PackingList::whereKey($list->id)->lockForUpdate()->first() ?? abort(404);
            $member = PackingListMember::withTrashed()
                ->where('packing_list_id', $locked->id)
                ->where('user_id', $account->id)
                ->first() ?? abort(404);
            if (! $member->trashed()) {
                return;
            }

            // 抜けていた間に空いた枠へ、ほかの人が参加していることがある。所有者を入れて10人まで
            if ($locked->members()->count() + 1 >= PackingList::MAX_PEOPLE) {
                throw new ApiException(ApiErrorCode::MemberLimitReached, 'このリストのメンバーは10人までです。');
            }
            if ($account->memberships()->count() >= User::MAX_JOINED_LISTS) {
                throw new ApiException(ApiErrorCode::JoinedListLimitReached, '参加できるリストは100件までです。');
            }
            // D-119：リンクで共有中のリストは共同編集にできない。抜けた後に所有者がリンクを作っていたら戻さない
            if ($locked->share_token !== null) {
                throw new ApiException(ApiErrorCode::ListNotPrivate, 'リンクで共有中のリストには戻れません。');
            }

            $member->restore();
        });
    }

    /**
     * D-260：抜けてから時間がたった行を、外したとき（API-59）と同じく片付けて完全に消す（毎日の整理、maintenance:cleanup）。
     * 戻す・参加し直すと同じ親リストのロックを取り、その間に戻った・片付けた行は消さない。
     */
    public function purgeLeft(Carbon $cutoff): int
    {
        $purged = 0;
        PackingListMember::onlyTrashed()->where('deleted_at', '<=', $cutoff)
            ->select(['id', 'packing_list_id'])->chunkById(100, function ($members) use ($cutoff, &$purged) {
                foreach ($members as $member) {
                    $purged += DB::transaction(function () use ($member, $cutoff) {
                        // 所有者が削除したリスト（一時削除中）のメンバーも片付ける
                        PackingList::withTrashed()->whereKey($member->packing_list_id)->lockForUpdate()->first();
                        $locked = PackingListMember::onlyTrashed()->whereKey($member->id)
                            ->where('deleted_at', '<=', $cutoff)->first();
                        if ($locked === null) {
                            return 0;
                        }

                        $this->forget($locked);
                        $locked->forceDelete();

                        return 1;
                    }, 3);
                }
            });

        return $purged;
    }

    /**
     * メンバーでなくなった人の、そのリストについての本人だけのものを消す（API-59・62・整理）。親リストをロックしてから呼ぶ。
     * D-124：見られなくなったリストを、その人のまとめ表示からも外す。
     * D-170：その人の「自分で並べた順」の位置も消す（もう一度参加したら、新しく参加したリストとして一番上に出す）。
     * D-236：その人の「自分だけ」のグループは、中の項目ごと消す（利用者が選んだ）。ほかのメンバーには見えていなかったので、
     * リストの版・更新日時は変えない。
     */
    private function forget(PackingListMember $member): void
    {
        $this->privateGroups->forgetMember($member->packing_list_id, $member->user_id);
        $this->combinedViews->forgetList($member->user_id, $member->packing_list_id);
        PackingListSortOrder::where('user_id', $member->user_id)
            ->where('packing_list_id', $member->packing_list_id)
            ->delete();
        // D-218：見られなくなったリストのピン留めも消す（もう一度参加したときに、前のピン留めを戻さない）
        PackingListPin::where('user_id', $member->user_id)
            ->where('packing_list_id', $member->packing_list_id)
            ->delete();
        // D-238：非表示も消す（もう一度参加したら、一覧に出した状態から始める）
        PackingListHide::where('user_id', $member->user_id)
            ->where('packing_list_id', $member->packing_list_id)
            ->delete();
    }
}
