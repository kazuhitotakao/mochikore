<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('saved_group_items', 'is_repeating')) {
            Schema::table('saved_group_items', function (Blueprint $table) {
                $table->boolean('is_repeating')->default(false);
            });
        }

        DB::transaction(function () {
            // 削除済みの項目や一般公開の写しも、復元・コピー時に元の繰り返し利用を引き継ぐ。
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
        // 項目の設定から、移行前にどのグループが繰り返し利用だったかは判別できない。
        Schema::table('saved_group_items', function (Blueprint $table) {
            $table->dropColumn('is_repeating');
        });
    }
};
