<?php

namespace App\Console\Commands;

use App\Services\DailyCleanupService;
use Illuminate\Console\Command;
use Throwable;

class CleanupExpiredData extends Command
{
    protected $signature = 'maintenance:cleanup';

    protected $description = '未認証アカウント・削除したリスト・抜けたメンバー・削除済みの持ち物・期限切れのログイン情報・使われなくなったタグ・古くなった写真の読み取りの記録を削除する（D-35・44・78・82・260・309）';

    public function handle(DailyCleanupService $service): int
    {
        try {
            $counts = $service->run();
        } catch (Throwable) {
            // SQLの例外にはメールアドレスなどが含まれ得るため、詳細を標準出力へ出さない。
            $this->error('定期削除に失敗しました。データベースの接続と実行環境を確認してください。');

            return self::FAILURE;
        }

        $this->info("未認証アカウント{$counts['users']}件、削除したリスト{$counts['lists']}件、抜けたメンバー{$counts['members']}件、削除済みの持ち物{$counts['items']}件、期限切れのログイン情報{$counts['tokens']}件、使われなくなったタグ{$counts['tags']}件、写真の読み取りの記録{$counts['photo_readings']}件を削除しました。");

        return self::SUCCESS;
    }
}
