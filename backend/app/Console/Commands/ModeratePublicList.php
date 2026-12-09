<?php

namespace App\Console\Commands;

use App\Services\PublicListService;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('public-lists:moderate {public_list : 取り下げる公開リストID（通報メールのURLの番号）}')]
#[Description('公開リストを運営が取り下げ、元のリストを運営による非公開にする（D-48・D-197）')]
class ModeratePublicList extends Command
{
    public function handle(PublicListService $service): int
    {
        $id = $this->argument('public_list');
        // C-02：IDを曖昧に数値へ変換せず、ほかのID入力と同じ安全な整数範囲で受け取る。
        $publicListId = preg_match('/^[1-9][0-9]*$/D', $id)
            ? filter_var($id, FILTER_VALIDATE_INT, ['options' => ['max_range' => 9007199254740991]])
            : false;

        if ($publicListId === false) {
            $this->error('有効な公開リストIDを指定してください。');

            return self::FAILURE;
        }

        $public = $service->moderate($publicListId);
        if ($public === null) {
            $this->error('公開リストが見つかりません。');

            return self::FAILURE;
        }

        $this->info("公開リストID {$publicListId} を取り下げました。");
        // 運営の非公開の解除は、この元のリストIDで lists:moderate --release を使う
        $this->info($public->packing_list_id === null
            ? '元のリストは削除済みです。'
            : "元のリストID {$public->packing_list_id} を運営により非公開にしました。");

        return self::SUCCESS;
    }
}
