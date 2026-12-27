<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        // D-283：チェックの履歴を1件ずつ番号で消せるように、履歴の行がないチェックを行として補う。
        // 対象は、すべての項目で記録を始める（D-264）前のチェックと、貼り付けでチェック済みで足した項目（API-74）。
        // 画面が「前回」「いつもの」の判定に使っている日時（last_checked_at・previous_checked_at）をそのまま写すだけで、
        // 今ある履歴は変えない。古いほう（1つ前）から先に足す
        foreach ([['previous_checked_at', 'previous_checked_by'], ['last_checked_at', 'checked_by']] as [$at, $by]) {
            DB::statement(
                "INSERT INTO packing_list_item_checks (packing_list_item_id, checked_at, checked_by)
                SELECT items.id, items.{$at}, items.{$by}
                FROM packing_list_items AS items
                WHERE items.{$at} IS NOT NULL
                AND NOT EXISTS (
                    SELECT 1 FROM packing_list_item_checks AS checks
                    WHERE checks.packing_list_item_id = items.id AND checks.checked_at = items.{$at}
                )"
            );
        }
    }

    public function down(): void
    {
        // 補った行は、前からある履歴の行と見分けられないので、戻さない（履歴を消さない）
    }
};
