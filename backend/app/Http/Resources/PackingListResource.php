<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * リスト本体（D-67）。API-06・08 の応答と、API-07 の土台。category を読み込んでから使う。
 */
class PackingListResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'category' => [
                'id' => $this->category->id,
                'name' => $this->category->name,
            ],
            // D-286：くり返し使うリストか（選んでいなければ、カテゴリーの初期設定）。画面はこれで「いつもの」・候補を出すかを決める
            'is_recurring' => $this->isRecurring(),
            // D-286：利用者が自分で選んだ設定か。false ならカテゴリーの初期設定に従っていて、カテゴリーを変えると一緒に変わる
            'is_recurring_chosen' => $this->is_recurring !== null,
            'is_public' => $this->is_public,
            'moderated_at' => $this->moderated_at,
            'updated_at' => $this->updated_at,
        ];
    }
}
