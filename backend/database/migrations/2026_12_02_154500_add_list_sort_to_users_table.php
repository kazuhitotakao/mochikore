<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // D-170：自分のリスト一覧（SC-05）の並び順。アカウントに覚え、どの端末でも同じ順で出す。
            // 値は App\Enums\ListSort。初めは今までと同じ更新が新しい順（D-24）
            $table->string('list_sort', 20)->default('updated_newest')->after('display_name');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('list_sort');
        });
    }
};
