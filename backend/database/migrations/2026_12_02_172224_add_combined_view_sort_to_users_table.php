<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // D-171：自分のリスト一覧（SC-05）のまとめ表示のカードの並び順。リスト一覧（list_sort）とは別に選ぶ。
            // 値は App\Enums\ListSort。初めは今までと同じ更新が新しい順（D-24）
            $table->string('combined_view_sort', 20)->default('updated_newest')->after('list_sort');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('combined_view_sort');
        });
    }
};
