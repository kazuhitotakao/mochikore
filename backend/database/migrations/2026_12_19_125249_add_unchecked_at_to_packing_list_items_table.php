<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            // D-245：1件ずつチェックを外した日時。外してから1分以内に付け直したら、外したのを取り消したとみなし、
            // 前のチェックの記録（last_checked_at・checked_by）を残す。日時は Laravel の now() で入れる。
            // 付け直した・まとめて外した・付け間違いを取り消した（D-122）ときは NULL に戻す
            $table->timestamp('unchecked_at')->nullable()->after('previous_checked_by');
        });
    }

    public function down(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropColumn('unchecked_at');
        });
    }
};
