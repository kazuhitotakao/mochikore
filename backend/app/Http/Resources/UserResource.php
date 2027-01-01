<?php

namespace App\Http\Resources;

use App\Models\User;
use App\Services\EmailChangeService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class UserResource extends JsonResource
{
    /**
     * @param  bool|null  $canUseAi  写真の読み取りを使えるか（D-309）。画面が入口を出すかを決める API-04 だけで渡し、null なら返さない
     * @param  bool  $isFakeAi  仮の読み取りか（D-305）
     */
    public function __construct(User $resource, private ?bool $canUseAi = null, private bool $isFakeAi = false)
    {
        parent::__construct($resource);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'has_public_lists' => $this->whenHas('public_lists_exists', fn () => (bool) $this->public_lists_exists),
            'email' => $this->email,
            'email_verified_at' => $this->email_verified_at,
            // D-119・D-127：共同編集のメンバーに見せる表示名。会員登録で必ず入れる
            'display_name' => $this->display_name,
            // D-107：確認リンクの期限（60分）を過ぎた変更先は確定できないので、確認中として返さない
            'pending_email' => $this->pending_email_requested_at
                && ! $this->pending_email_requested_at->copy()->addMinutes(EmailChangeService::LINK_LIFETIME_MINUTES)->isPast()
                    ? $this->pending_email
                    : null,
            'can_use_ai' => $this->when($this->canUseAi !== null, $this->canUseAi),
            // 仮の読み取りのときだけ返す。画面が「写真は外部へ送りません」と出す（SC-22-2）。本番では返さない
            'is_fake_ai' => $this->when($this->canUseAi === true && $this->isFakeAi, true),
        ];
    }
}
