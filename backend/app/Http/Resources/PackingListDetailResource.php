<?php

namespace App\Http\Resources;

use App\Models\PackingList;
use App\Models\PackingListGroup;
use App\Models\PackingListItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * API-07 自分のリストの内容。リスト本体に grouping_revision・groups・items を加える（D-67）。
 * category・groups・items を表示順で読み込み、loadMemberNames() でメンバーの数（いれば所有者とメンバーも）を読んでから使う（D-130・D-223）。
 */
class PackingListDetailResource extends JsonResource
{
    /**
     * @param  Collection<int, float>  $purchaseIntervals  項目のID → 普段の購入間隔（PurchaseIntervalService::forItems、D-278）
     * @param  bool  $canUseAi  見ている本人が写真の読み取りを使えるか（D-309）
     * @param  bool  $isFakeAi  仮の読み取りか（D-305）
     */
    public function __construct(
        PackingList $resource,
        private Collection $purchaseIntervals,
        private bool $canUseAi,
        private bool $isFakeAi,
    ) {
        parent::__construct($resource);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $isOwner = $this->user_id === $request->user()->id;
        $hasInvite = $isOwner && $this->hasValidInvite();
        // D-130・D-223：メンバーがいる共同編集のリストで、今の所有者・メンバーがチェック・追加・変更した持ち物だけ表示名を返す
        $names = PackingListItemResource::memberNames($this->resource);

        return [
            ...(new PackingListResource($this->resource))->toArray($request),
            // D-202：公開は所有者だけの操作で、共同編集中は公開も更新もできないので、メンバーには公開中を返さない（API-05 と同じ）
            'is_public' => $isOwner && $this->is_public,
            // D-198：自分のリスト一覧（SC-05）へ戻ったとき、読み直しを待たずに作成日の並びにも置くため
            'created_at' => $this->created_at,
            'grouping_revision' => $this->grouping_revision,
            // D-114：所有者の画面だけで、作った限定公開のリンクを表示する（なければ null）
            'share_token' => $isOwner ? $this->share_token : null,
            // D-136：公開内容を保存した日時（「11/29の内容」）。公開していなければ null
            'public_list_id' => $isOwner ? $this->publicList?->id : null,
            'public_updated_at' => $isOwner ? $this->publicList?->content_updated_at : null,
            // D-119：所有者かと、共同編集のメンバーの数（所有者を除く）。招待リンクは所有者にだけ、期限内のものを返す
            'is_owner' => $isOwner,
            // D-279：見ている本人の利用者ID。リストの上の買い足し候補の行（SC-07-30）の見送りと表示の設定を、
            // 画面が端末に利用者ごとに覚えるための鍵にする（同じ端末の別のアカウントと混ぜない）。ほかの人のIDは返さない（D-119）
            'viewer_id' => $request->user()->id,
            // D-309：true のときだけ、画面が「選んで追加」（SC-08）に「写真から」を出す
            'can_use_ai' => $this->canUseAi,
            // 仮の読み取りのときだけ返す（API-04 と同じ）
            'is_fake_ai' => $this->when($this->canUseAi && $this->isFakeAi, true),
            'member_count' => $this->members_count,
            // D-268：リスト名の下に出す、所有者とメンバー全員の表示名と色の番号（所有者が先、あとは参加した順。自分も入る）。
            // 項目の行は頭文字の丸だけなので、誰の色かをここで見分ける。個人用のリストでは空。利用者のIDは返さない（D-119）
            'members' => $names->values()->all(),
            'invite_token' => $hasInvite ? $this->invite_token : null,
            'invite_expires_at' => $hasInvite ? $this->invite_expires_at : null,
            'groups' => $this->groups->map(fn (PackingListGroup $group) => [
                'id' => $group->id,
                'name' => $group->name,
                'sort_order' => $group->sort_order,
                'is_checked' => $group->is_checked,
                // D-122：チェックの動き（normal・repeat）
                'check_mode' => $group->check_mode,
                // D-250：非表示にしたグループか。中の項目もまとめて隠れる
                'is_hidden' => $group->is_hidden,
            ]),
            'items' => $this->items->map(fn (PackingListItem $item) => [
                'id' => $item->id,
                'name' => $item->name,
                // D-141：補足のメモ（なければ null）
                'memo' => $item->memo,
                'group_id' => $item->group_id,
                // D-295：未分類の項目の置き場所。どのグループのすぐ上か（null は全部のグループの下・グループの中の項目）
                'above_group_id' => $item->above_group_id,
                'sort_order' => $item->sort_order,
                'is_checked' => $item->is_checked,
                // D-250：非表示にした項目か
                'is_hidden' => $item->is_hidden,
                'last_checked_at' => $item->last_checked_at,
                // D-270：その1つ前にチェックを付けた日時（なければ null）。あれば2回以上チェックしているので、「いつもの」（SC-08）に出す
                'previous_checked_at' => $item->previous_checked_at,
                // D-278：普段の購入間隔（日数、0.5日刻み）。くり返し使うリスト（D-286）で計算できた項目だけ。それ以外は null
                'purchase_interval_days' => $this->purchaseIntervals->get($item->id),
                // D-130：最後にチェックを付けた人。自分の分も返し、外しても残す（チェック済みの行・チェックの履歴に出す、D-266）
                'checked_by' => PackingListItemResource::checkedBy($item, $names),
                // D-223：最後に追加した人・名前かメモを変えた人。チェックしていない持ち物の行に出す（自分の分も返す）
                'edited_by' => PackingListItemResource::editedBy($item, $names),
            ]),
        ];
    }
}
