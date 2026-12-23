<?php

namespace App\Console\Commands;

use App\Services\TagService;
use Illuminate\Console\Attributes\Description;
use Illuminate\Console\Attributes\Signature;
use Illuminate\Console\Command;

#[Signature('tags:delete {tag : 消すタグの名前（「#」なし。全角半角・大小・ひらがなカタカナの違いは同じタグ）}')]
#[Description('不適切なタグを運営が消し、付いていた公開リストから外す（D-82）。初期タグは TagSeeder から外す')]
class DeleteTag extends Command
{
    public function handle(TagService $service): int
    {
        // D-82：通報は公開リストの単位なので、タグは運営が名前で選んで消す。通報から自動では実行しない
        $result = $service->delete(trim((string) $this->argument('tag')));

        if ($result['tag'] === null) {
            $this->error('タグが見つかりません。');

            return self::FAILURE;
        }

        if (! $result['deleted']) {
            // 公開のたびに CategorySeeder（TagSeeder）で入れ直されるので、コマンドでは消さない
            $this->error("「{$result['tag']->name}」は初期タグです。消すときは TagSeeder から外してください。");

            return self::FAILURE;
        }

        $this->info("タグ「{$result['tag']->name}」を削除し、公開リスト{$result['lists']}件から外しました。");

        return self::SUCCESS;
    }
}
