<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * D-248：D-243 の移行の後に、旧画面から保存された check_mode=repeat を、同じ決まりで中の項目へ移す。
     * これより後は、どの保存でも repeat を残さない。
     */
    public function up(): void
    {
        DB::transaction(function () {
            // D-243 の移行と同じく、削除済みの項目や一般公開の写しも対象にする（復元・コピーで設定を引き継ぐ）
            foreach ([
                ['packing_list_items', 'group_id', 'packing_list_groups'],
                ['public_list_items', 'group_id', 'public_list_groups'],
                ['saved_group_items', 'saved_group_id', 'saved_groups'],
            ] as [$items, $groupKey, $groups]) {
                DB::table($items)
                    ->where($items.'.is_repeating', false)
                    ->whereIn($items.'.'.$groupKey, DB::table($groups)->select('id')->where('check_mode', 'repeat'))
                    ->update(['is_repeating' => true]);

                DB::table($groups)->where('check_mode', 'repeat')->update(['check_mode' => 'normal']);
            }
        });
    }

    public function down(): void
    {
        // 項目の設定から、どのグループが repeat だったかは判別できないので戻さない
    }
};
