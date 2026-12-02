<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('combined_views', function (Blueprint $table) {
            // D-171：「手動で並べ替え」での位置（上から0〜）。まとめ表示は本人だけのものなので、行に持つ（D-124）。
            // null は「まだ並べていない」で、一覧の一番上に出す
            $table->unsignedSmallInteger('sort_order')->nullable()->after('name');
        });
    }

    public function down(): void
    {
        Schema::table('combined_views', function (Blueprint $table) {
            $table->dropColumn('sort_order');
        });
    }
};
